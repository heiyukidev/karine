import { compact, filter, find, get, map, merge, omit, some } from 'lodash'
import { ExternalTaskSourceKind } from '@karine/types'
import {
  SERIES_ADVANCE,
  SERIES_KIND,
  SERIES_SLOT_MS_MODE,
  SERIES_SLOT_WRITE,
  addExceptionOccurrence,
  attachTracking,
  classifySeriesSlotWrite,
  closeOpenTrackingInterval,
  hasTracking,
  openTrackingInterval,
  removeExceptionOccurrence,
  seriesSlotMs,
  seriesState,
  type SeriesAdvance,
  type SeriesSlotWrite,
} from '@karine/types/series'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { assertOwnerCanWriteTask } from './taskShareAuthz'
import { getNextOccurrenceTime, normalizeRecurrence, toDomainRecurrenceWrite, withoutSuppression } from './recurrence'
import { seriesMutationSlot, seriesTasksByMaterializedSlot, slotStillOwnedBySeries } from './seriesSlotMaps'
import {
  domainTaskCopyFields,
  fromConvexTask,
  materializedOccurrenceSlot,
  trackingFromConvexHabit,
  trackingFromDoc,
  trackingWritePatch,
  type ConvexTaskDoc,
} from './taskDoc'
import { assertSlotCompletable } from './slotTimeline'
import { isArchivedHabitTask, isTrackingEnabledForSeries, loadSeries, toConvexTracking } from './seriesHead'
import { scheduleTaskDomainEvent } from './productAnalytics'
import { getSeriesTasks } from './seriesTasks'
import { deleteTaskWithAttachments, insertTaskCopyingAttachments } from './taskAttachments'
import { getDocById } from './getDocById'

const withUpdatedAt = <T extends Record<string, unknown>>(fields: T) =>
  merge({}, fields, { updatedAt: Date.now() }) as T & { updatedAt: number }

const buildDetachedGoogleEvent = (
  task: Pick<ConvexTaskDoc, 'googleEvent'>,
  originalSlotDueTime: number,
  detachedDueTime: number | undefined,
) => {
  if (!task.googleEvent || detachedDueTime === undefined) return undefined
  return {
    ...task.googleEvent,
    originalStartTimeUnix: originalSlotDueTime,
    instanceStartTimeUnix: detachedDueTime,
    syncAt: undefined,
    isTheOriginalTask: false,
  }
}

const buildOccurrence = (params: {
  task: ConvexTaskDoc
  occurrenceDueTime: number
  status: string
  completedAt?: number
  canonicalOwnerId?: string
}): Record<string, unknown> => {
  const { task, occurrenceDueTime, status, completedAt, canonicalOwnerId } = params
  const recurrence = normalizeRecurrence(task.recurrence)
  const duration = task.endTime && task.dueTime ? task.endTime - task.dueTime : undefined
  const occurrenceEndTime = duration !== undefined ? occurrenceDueTime + duration : task.endTime

  const isActive = status === 'active'
  const copyBase = isActive
    ? (omit(domainTaskCopyFields(task), ['completedAt']) as Record<string, unknown>)
    : domainTaskCopyFields(task)

  const recurrencePatch = recurrence
    ? toDomainRecurrenceWrite(
        {
          ...recurrence,
          isActive,
          previousTaskId: task._id,
          rootTaskId: recurrence.rootTaskId ?? task._id,
        },
        task.dueTime,
      )
    : recurrence

  const result: Record<string, unknown> = {
    ...copyBase,
    ...(canonicalOwnerId && { ownerId: canonicalOwnerId }),
    originalOccurrenceDueTime: occurrenceDueTime,
    dueTime: occurrenceDueTime,
    endTime: occurrenceEndTime,
    status,
    updatedAt: Date.now(),
    recurrence: recurrencePatch,
    googleEvent: buildDetachedGoogleEvent(task, occurrenceDueTime, occurrenceDueTime),
  }

  if (isActive) {
    result.completedAt = undefined
  } else {
    result.completedAt = completedAt
  }

  return result
}

const findById = async (ctx: MutationCtx, taskId: string) => {
  try {
    return await getDocById(ctx, 'tasks', taskId)
  } catch {
    return null
  }
}

const isGoogleExternalTask = (task: Doc<'tasks'>) =>
  get(fromConvexTask(task), ['externalSource', 'kind']) === ExternalTaskSourceKind.GoogleEvent

const removeSlotExceptionsFromSeries = async (
  ctx: MutationCtx,
  seriesTasks: Awaited<ReturnType<typeof getSeriesTasks>>,
  slot: number,
) => {
  await Promise.all(
    map(seriesTasks, async (seriesTask) => {
      const recurrence = normalizeRecurrence(seriesTask.recurrence)
      if (!recurrence) return
      const prior = recurrence.exceptionOccurrences ?? []
      const exceptionOccurrences = removeExceptionOccurrence(prior, slot)
      if (exceptionOccurrences.length === prior.length) return
      await ctx.db.patch(
        seriesTask._id,
        withUpdatedAt({
          recurrence: toDomainRecurrenceWrite({ ...recurrence, exceptionOccurrences }, seriesTask.dueTime),
        }),
      )
    }),
  )
}

const clearUnownedSlotExceptionsFromSeries = async (
  ctx: MutationCtx,
  seriesTasks: Awaited<ReturnType<typeof getSeriesTasks>>,
  rootId: string,
  slot: number,
  excludeTaskId: string,
) => {
  if (slotStillOwnedBySeries(seriesTasks, rootId, slot, excludeTaskId)) return
  await removeSlotExceptionsFromSeries(ctx, seriesTasks, slot)
}

const capSeriesEndAtAtRoot = async (
  ctx: MutationCtx,
  rootTaskId: string,
  occurrenceDueTime: number,
  rootDoc?: Doc<'tasks'> | null,
) => {
  const splitEndAt = Math.max(0, occurrenceDueTime - 1)
  const root = rootDoc ?? (await getDocById(ctx, 'tasks', rootTaskId))
  if (!root) return
  const rootRecurrence = normalizeRecurrence(root.recurrence)
  if (!rootRecurrence) return
  const existingEndAt = rootRecurrence.endAt
  const boundedEndAt = existingEndAt !== undefined ? Math.min(existingEndAt, splitEndAt) : splitEndAt
  await ctx.db.patch(
    root._id,
    withUpdatedAt({
      recurrence: toDomainRecurrenceWrite({ ...rootRecurrence, endAt: boundedEndAt }, root.dueTime),
    }),
  )
}

const isPeeledSeriesContinuation = (member: Doc<'tasks'>, seriesTasks: Doc<'tasks'>[]) => {
  if (member.status !== 'active') return false
  const previousTaskId = member.recurrence?.previousTaskId
  if (!previousTaskId) return false
  const previous = find(seriesTasks, (seriesTask) => seriesTask._id === previousTaskId)
  return previous?.status === 'completed' || previous?.status === 'archived'
}

const isDetachedExceptionOccurrenceMember = (member: Doc<'tasks'>, seriesTasks: Doc<'tasks'>[]) =>
  typeof member.originalOccurrenceDueTime === 'number' &&
  member.recurrence?.isActive === false &&
  !!member.recurrence?.previousTaskId &&
  !isPeeledSeriesContinuation(member, seriesTasks)

const syncHabitAcrossSeriesMembers = async (
  ctx: MutationCtx,
  seriesTasks: Doc<'tasks'>[],
  headTaskId: string,
  tracking: ReturnType<typeof toConvexTracking>,
) => {
  const siblingsWithTracking = filter(
    seriesTasks,
    (member) => member._id !== headTaskId && hasTracking(trackingFromDoc(member)),
  )
  const patch = trackingWritePatch(tracking)
  await Promise.all(map(siblingsWithTracking, (member) => ctx.db.patch(member._id, withUpdatedAt(patch))))
}

const syncRecurrenceIsActiveAcrossSeriesMembers = async (
  ctx: MutationCtx,
  seriesTasks: Doc<'tasks'>[],
  headTaskId: string,
  isActive: boolean,
) => {
  const membersWithRecurrence = filter(seriesTasks, (member) => {
    if (member._id === headTaskId) return false
    if (!normalizeRecurrence(member.recurrence)?.rrule) return false
    if (isDetachedExceptionOccurrenceMember(member, seriesTasks)) return false
    return true
  })
  await Promise.all(
    map(membersWithRecurrence, (member) => {
      const memberRecurrence = normalizeRecurrence(member.recurrence)!
      return ctx.db.patch(
        member._id,
        withUpdatedAt({
          recurrence: toDomainRecurrenceWrite({ ...memberRecurrence, isActive }, member.dueTime),
        }),
      )
    }),
  )
}

type AttachTrackingOnCreateSync = {
  ctx: MutationCtx
  seriesTasks: Doc<'tasks'>[]
  headTaskId: string
  tracking: ReturnType<typeof toConvexTracking>
}

export function attachTrackingOnCreate(): ReturnType<typeof toConvexTracking>
export function attachTrackingOnCreate(sync: AttachTrackingOnCreateSync): Promise<void>
export function attachTrackingOnCreate(sync?: AttachTrackingOnCreateSync) {
  if (!sync) return toConvexTracking(attachTracking(null, Date.now(), false))
  return syncHabitAcrossSeriesMembers(sync.ctx, sync.seriesTasks, sync.headTaskId, sync.tracking)
}

type PeelReason = 'complete' | 'archive'

const peel = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  writeTask: Doc<'tasks'>,
  rootTaskId: string,
  occurrenceDueTime: number,
  reason: PeelReason,
) => {
  const writeRecurrence = normalizeRecurrence(writeTask.recurrence)
  if (!writeRecurrence?.rrule) return writeTask

  if (reason === 'complete' && writeTask.status === 'completed') return writeTask
  if (reason === 'archive' && writeTask.status === 'archived') return writeTask

  const completedAt = reason === 'complete' ? Date.now() : undefined

  await ctx.db.patch(
    writeTask._id,
    withUpdatedAt({
      status: reason === 'complete' ? 'completed' : 'archived',
      ...(reason === 'complete' ? { completedAt } : {}),
      recurrence: toDomainRecurrenceWrite(
        {
          ...writeRecurrence,
          isActive: false,
          rootTaskId: writeRecurrence.rootTaskId ?? writeTask._id,
          ...(reason === 'complete' ? { endAt: completedAt } : {}),
        },
        writeTask.dueTime,
      ),
    }),
  )

  const refreshedSeriesTasks = await getSeriesTasks(ctx, rootTaskId)
  const consumedSlotTimes = new Set(
    compact(
      map(
        filter(refreshedSeriesTasks, (seriesTask) =>
          reason === 'complete'
            ? seriesTask.status === 'completed'
            : seriesTask.status === 'completed' || seriesTask.status === 'archived',
        ),
        (seriesTask) => seriesSlotMs(fromConvexTask(seriesTask), SERIES_SLOT_MS_MODE.ownership),
      ),
    ),
  )

  const afterTime =
    reason === 'complete' ? Math.max(occurrenceDueTime, completedAt!) : Math.max(occurrenceDueTime, Date.now())

  const nextOccurrenceDueTime =
    typeof writeTask.dueTime === 'number'
      ? getNextOccurrenceTime({
          dueTime: writeTask.dueTime,
          recurrence: writeRecurrence,
          afterTime,
          completedDueTimes: consumedSlotTimes,
        })
      : undefined

  if (nextOccurrenceDueTime) {
    const existingNextActive = find(
      refreshedSeriesTasks,
      (seriesTask) =>
        seriesTask.status === 'active' &&
        seriesTask.dueTime === nextOccurrenceDueTime &&
        seriesTask.recurrence?.previousTaskId === writeTask._id,
    )

    if (!existingNextActive) {
      const newId = await insertTaskCopyingAttachments(
        ctx,
        writeTask._id,
        buildOccurrence({
          task: writeTask,
          occurrenceDueTime: nextOccurrenceDueTime,
          status: 'active',
          canonicalOwnerId: writeTask.ownerId,
        }) as Record<string, unknown>,
      )

      if (reason === 'complete') {
        await scheduleTaskDomainEvent(ctx, user._id, 'task_completed', String(writeTask._id), {
          branch: 'recurring_complete_with_next',
        })
        return (await ctx.db.get(newId))!
      }
    }
  }

  if (reason === 'complete') {
    await scheduleTaskDomainEvent(ctx, user._id, 'task_completed', String(writeTask._id), {
      branch: 'recurring_complete_template',
    })
  } else {
    await scheduleTaskDomainEvent(ctx, user._id, 'task_archived', String(writeTask._id), { scope: 'occurrence' })
  }
  return (await ctx.db.get(writeTask._id))!
}

type MaterializeOutcome = 'completed' | 'archived' | 'deleted'

const materialize = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  writeTask: Doc<'tasks'>,
  seriesTasks: Awaited<ReturnType<typeof getSeriesTasks>>,
  occurrenceDueTime: number,
  outcome: MaterializeOutcome,
  options?: {
    completedAt?: number
    eventTaskId?: string
    materializedMemberTask?: Doc<'tasks'>
  },
) => {
  const normalizedRecurrence = normalizeRecurrence(writeTask.recurrence)
  if (!normalizedRecurrence?.rrule) return await ctx.db.get(writeTask._id)

  const tasksBySlot = seriesTasksByMaterializedSlot(seriesTasks)
  const atSlot = tasksBySlot.get(occurrenceDueTime)

  if (outcome === 'archived') {
    const existingArchived = find(atSlot, (seriesTask) => seriesTask.status === 'archived')
    if (existingArchived) return existingArchived
  }

  if (outcome === 'completed') {
    const existingCompleted = find(atSlot, (seriesTask) => seriesTask.status === 'completed')
    if (existingCompleted) return existingCompleted
  }

  const materializedMember = options?.materializedMemberTask ?? get(atSlot, 0)

  if (outcome === 'deleted') {
    const eventTaskId = options?.eventTaskId ?? String(writeTask._id)
    const deletedMember =
      options?.materializedMemberTask ?? find(atSlot, (seriesTask) => seriesTask._id !== writeTask._id)
    await ctx.db.patch(
      writeTask._id,
      withUpdatedAt({
        recurrence: toDomainRecurrenceWrite(
          {
            ...normalizedRecurrence,
            exceptionOccurrences: addExceptionOccurrence(
              normalizedRecurrence.exceptionOccurrences ?? [],
              occurrenceDueTime,
            ),
          },
          writeTask.dueTime,
        ),
      }),
    )

    if (deletedMember) {
      await deleteTaskWithAttachments(ctx, deletedMember._id)
      await scheduleTaskDomainEvent(ctx, user._id, 'task_deleted', eventTaskId, { scope: 'occurrence' })
      return await ctx.db.get(writeTask._id)
    }

    await scheduleTaskDomainEvent(ctx, user._id, 'task_deleted', eventTaskId, { scope: 'virtual_only' })
    return await ctx.db.get(writeTask._id)
  }

  await ctx.db.patch(
    writeTask._id,
    withUpdatedAt({
      recurrence: toDomainRecurrenceWrite(
        {
          ...normalizedRecurrence,
          exceptionOccurrences: addExceptionOccurrence(
            normalizedRecurrence.exceptionOccurrences ?? [],
            occurrenceDueTime,
          ),
        },
        writeTask.dueTime,
      ),
    }),
  )

  if (materializedMember && outcome === 'completed' && materializedMember._id !== writeTask._id) {
    const completedAt = options?.completedAt ?? Date.now()
    const taskRecurrence = normalizeRecurrence(materializedMember.recurrence)
    await ctx.db.patch(
      materializedMember._id,
      withUpdatedAt({
        status: 'completed',
        completedAt,
        recurrence: taskRecurrence
          ? toDomainRecurrenceWrite(
              {
                ...taskRecurrence,
                isActive: false,
                rootTaskId: normalizedRecurrence.rootTaskId ?? writeTask._id,
              },
              writeTask.dueTime,
            )
          : taskRecurrence,
      }),
    )
    await scheduleTaskDomainEvent(ctx, user._id, 'task_completed', String(materializedMember._id), {
      branch: 'materialized_occurrence',
    })
    return await ctx.db.get(materializedMember._id)
  }

  if (materializedMember && outcome === 'archived') {
    await ctx.db.patch(materializedMember._id, withUpdatedAt({ status: 'archived' }))
    await scheduleTaskDomainEvent(ctx, user._id, 'task_archived', String(materializedMember._id), {
      scope: 'occurrence',
    })
    return await ctx.db.get(materializedMember._id)
  }

  const completedAt = options?.completedAt ?? Date.now()
  const newId = await insertTaskCopyingAttachments(
    ctx,
    writeTask._id,
    buildOccurrence({
      task: writeTask,
      occurrenceDueTime,
      status: outcome === 'completed' ? 'completed' : 'archived',
      completedAt: outcome === 'completed' ? completedAt : undefined,
      canonicalOwnerId: writeTask.ownerId,
    }) as Record<string, unknown>,
  )

  if (outcome === 'completed') {
    await scheduleTaskDomainEvent(ctx, user._id, 'task_completed', String(newId), { branch: 'virtual_occurrence' })
  } else {
    await scheduleTaskDomainEvent(ctx, user._id, 'task_archived', String(newId), { scope: 'occurrence' })
  }
  return await ctx.db.get(newId)
}

const truncateSeriesForArchive = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  writeTask: Doc<'tasks'>,
  seriesTasks: Awaited<ReturnType<typeof getSeriesTasks>>,
  rootTaskId: string,
  resolvedOccurrence: number,
  eventTaskId: string,
) => {
  const rootDoc = rootTaskId === writeTask._id ? writeTask : await getDocById(ctx, 'tasks', rootTaskId)
  await capSeriesEndAtAtRoot(ctx, rootTaskId, resolvedOccurrence, rootDoc)
  const archivedPivot = await materialize(ctx, user, writeTask, seriesTasks, resolvedOccurrence, 'archived')
  const refreshedSeriesTasks = await getSeriesTasks(ctx, rootTaskId)
  const laterTasks = filter(refreshedSeriesTasks, (seriesTask) => {
    const slot = seriesMutationSlot(seriesTask)
    return typeof slot === 'number' && slot > resolvedOccurrence
  })
  for (const laterTask of laterTasks) {
    await ctx.db.patch(laterTask._id, withUpdatedAt({ status: 'archived' }))
  }
  await scheduleTaskDomainEvent(ctx, user._id, 'task_archived', eventTaskId, { scope: 'truncate_future' })
  return archivedPivot ?? (await ctx.db.get(writeTask._id))
}

const truncateSeriesForDelete = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  writeTask: Doc<'tasks'>,
  seriesTasks: Awaited<ReturnType<typeof getSeriesTasks>>,
  rootTaskId: string,
  resolvedOccurrence: number,
  eventTaskId: string,
) => {
  const rootDoc = rootTaskId === writeTask._id ? writeTask : await getDocById(ctx, 'tasks', rootTaskId)
  await capSeriesEndAtAtRoot(ctx, rootTaskId, resolvedOccurrence, rootDoc)
  await materialize(ctx, user, writeTask, seriesTasks, resolvedOccurrence, 'deleted', { eventTaskId })
  const refreshedSeriesTasks = await getSeriesTasks(ctx, rootTaskId)
  const laterTasks = filter(refreshedSeriesTasks, (seriesTask) => {
    const slot = seriesMutationSlot(seriesTask)
    return typeof slot === 'number' && slot > resolvedOccurrence
  })
  for (const laterTask of laterTasks) {
    await deleteTaskWithAttachments(ctx, laterTask._id)
  }
  const remainingWrite = await ctx.db.get(writeTask._id)
  if (remainingWrite && seriesMutationSlot(remainingWrite) === resolvedOccurrence) {
    await deleteTaskWithAttachments(ctx, writeTask._id)
  }
  await scheduleTaskDomainEvent(ctx, user._id, 'task_deleted', eventTaskId, { scope: 'truncate_future' })
  return await ctx.db.get(writeTask._id)
}

type SeriesFieldUpdates = Record<string, unknown>

const buildDetachedOccurrenceFields = (head: Doc<'tasks'>, slotMs: number, fieldUpdates: SeriesFieldUpdates) => {
  const headDueTime = get(head, 'dueTime')
  const headEndTime = get(head, 'endTime')
  const duration = headEndTime && headDueTime ? headEndTime - headDueTime : undefined
  const rawDueUpdate = get(fieldUpdates, 'dueTime')
  const dueTime = rawDueUpdate === null ? undefined : rawDueUpdate !== undefined ? (rawDueUpdate as number) : slotMs
  const endTime =
    dueTime !== undefined && duration !== undefined
      ? dueTime + duration
      : dueTime === undefined
        ? undefined
        : headEndTime

  return {
    ...domainTaskCopyFields(head),
    ...fieldUpdates,
    originalOccurrenceDueTime: slotMs,
    dueTime,
    endTime,
    googleEvent: buildDetachedGoogleEvent(head, slotMs, dueTime),
  }
}

export const split = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  task: Doc<'tasks'>,
  occurrenceDueTime: number,
  fieldUpdates: SeriesFieldUpdates,
  imageStorageId?: Id<'_storage'> | null,
) => {
  const normalizedRecurrence = normalizeRecurrence(task.recurrence)!
  const splitEndAt = Math.max(0, occurrenceDueTime - 1)
  const existingEndAt = normalizedRecurrence.endAt
  const boundedEndAt = existingEndAt !== undefined ? Math.min(existingEndAt, splitEndAt) : splitEndAt

  await ctx.db.patch(
    task._id,
    withUpdatedAt({
      recurrence: toDomainRecurrenceWrite({ ...normalizedRecurrence, endAt: boundedEndAt }, task.dueTime),
    }),
  )

  const recurrenceSource = normalizedRecurrence
  const updateRecurrence = (get(fieldUpdates, 'recurrence') as Record<string, unknown>) ?? {}
  const detachedRecurrence = toDomainRecurrenceWrite({
    ...omit(withoutSuppression(recurrenceSource), ['rootTaskId']),
    ...omit(withoutSuppression(updateRecurrence as never), ['rootTaskId']),
    rrule: (get(updateRecurrence, 'rrule') as string) ?? recurrenceSource.rrule,
    exceptionOccurrences: (get(updateRecurrence, 'exceptionOccurrences') as number[] | undefined) ?? [],
    timezone: (get(updateRecurrence, 'timezone') as string) ?? recurrenceSource.timezone ?? 'UTC',
    isActive: get(updateRecurrence, 'isActive') !== false,
    previousTaskId: task._id,
  })

  const newId = await insertTaskCopyingAttachments(
    ctx,
    task._id,
    {
      ...buildDetachedOccurrenceFields(task, occurrenceDueTime, fieldUpdates),
      ownerId: user._id,
      recurrence: detachedRecurrence,
      updatedAt: Date.now(),
    },
    imageStorageId !== undefined ? { imageStorageId } : undefined,
  )

  const saved = await ctx.db.get(newId)
  if (saved && saved.recurrence?.rrule) {
    await ctx.db.patch(
      newId,
      withUpdatedAt({
        recurrence: { ...saved.recurrence, rootTaskId: newId },
      }),
    )
  }
  return await ctx.db.get(newId)
}

export const detach = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  task: Doc<'tasks'>,
  occurrenceDueTime: number,
  fieldUpdates: SeriesFieldUpdates,
  imageStorageId?: Id<'_storage'> | null,
) => {
  const normalizedRecurrence = normalizeRecurrence(task.recurrence)!

  const exceptionOccurrences = addExceptionOccurrence(
    normalizedRecurrence.exceptionOccurrences ?? [],
    occurrenceDueTime,
  )
  await ctx.db.patch(
    task._id,
    withUpdatedAt({
      recurrence: toDomainRecurrenceWrite({ ...normalizedRecurrence, exceptionOccurrences }, task.dueTime),
    }),
  )

  const newId = await insertTaskCopyingAttachments(
    ctx,
    task._id,
    {
      ...buildDetachedOccurrenceFields(task, occurrenceDueTime, fieldUpdates),
      ownerId: user._id,
      recurrence: toDomainRecurrenceWrite(
        {
          ...normalizedRecurrence,
          isActive: false,
          previousTaskId: task._id,
          rootTaskId: normalizedRecurrence.rootTaskId ?? task._id,
        },
        task.dueTime,
      ),
      updatedAt: Date.now(),
    },
    imageStorageId !== undefined ? { imageStorageId } : undefined,
  )

  return await ctx.db.get(newId)
}

export type OccurrenceSlotWriteAction = 'complete' | 'archive' | 'delete' | 'update'

export type OccurrenceWriteTarget = {
  loadedTask: Doc<'tasks'>
  writeTask: Doc<'tasks'>
  seriesTasks: Doc<'tasks'>[]
  rootTaskId: string
}

type SeriesMemberWalkArgs = {
  writeTarget: OccurrenceWriteTarget
  slotMs?: number
  thisAndFollowing?: boolean
  eventTaskId: string
}

const assertThisAndFollowingSlot = (args: SeriesMemberWalkArgs, kind: 'archive' | 'delete') => {
  if (args.slotMs === undefined) {
    throw new Error(
      kind === 'archive'
        ? 'occurrenceDueTime is required when archiveAllNext is set'
        : 'occurrenceDueTime is required when deleteAllNext is set',
    )
  }
  const writeRecurrenceOn = get(seriesState(fromConvexTask(args.writeTarget.writeTask), Date.now()), 'recurrenceOn')
  if (!writeRecurrenceOn) {
    throw new Error(
      kind === 'archive'
        ? 'Cannot archive-all-next: recurrence is not active'
        : 'Cannot delete-all-next: recurrence is not active',
    )
  }
  return args.slotMs
}

export const archiveSeries = async (ctx: MutationCtx, user: Doc<'users'>, args: SeriesMemberWalkArgs) => {
  const { writeTask, seriesTasks, rootTaskId } = args.writeTarget
  if (args.thisAndFollowing) {
    const slotMs = assertThisAndFollowingSlot(args, 'archive')
    return await truncateSeriesForArchive(ctx, user, writeTask, seriesTasks, rootTaskId, slotMs, args.eventTaskId)
  }

  const writeRecurrence = normalizeRecurrence(writeTask.recurrence)
  if (writeRecurrence?.rrule) {
    const reloaded = await loadSeries(ctx, String(writeTask._id))
    const seriesTasksForArchive = reloaded?.members ?? []
    for (const seriesTask of seriesTasksForArchive) {
      await ctx.db.patch(seriesTask._id, withUpdatedAt({ status: 'archived' }))
    }
    if (!some(seriesTasksForArchive, (st) => st._id === rootTaskId)) {
      const rootDoc = await getDocById(ctx, 'tasks', rootTaskId)
      if (rootDoc) {
        await ctx.db.patch(rootDoc._id, withUpdatedAt({ status: 'archived' }))
      }
    }
    if (writeTask._id !== rootTaskId && !some(seriesTasksForArchive, (st) => st._id === writeTask._id)) {
      const strayDoc = await ctx.db.get(writeTask._id)
      if (strayDoc) {
        await ctx.db.patch(writeTask._id, withUpdatedAt({ status: 'archived' }))
      }
    }
  } else {
    await ctx.db.patch(writeTask._id, withUpdatedAt({ status: 'archived' }))
  }
  await scheduleTaskDomainEvent(ctx, user._id, 'task_archived', String(writeTask._id), { scope: 'full' })
  return await ctx.db.get(writeTask._id)
}

export const deleteSeries = async (ctx: MutationCtx, user: Doc<'users'>, args: SeriesMemberWalkArgs) => {
  const { writeTask, seriesTasks, rootTaskId } = args.writeTarget
  if (args.thisAndFollowing) {
    const slotMs = assertThisAndFollowingSlot(args, 'delete')
    return await truncateSeriesForDelete(ctx, user, writeTask, seriesTasks, rootTaskId, slotMs, args.eventTaskId)
  }

  const writeRecurrence = normalizeRecurrence(writeTask.recurrence)
  if (writeRecurrence?.rrule) {
    const seriesTasksForDelete = await getSeriesTasks(ctx, rootTaskId)
    for (const seriesTask of seriesTasksForDelete) {
      await deleteTaskWithAttachments(ctx, seriesTask._id)
    }
    if (!some(seriesTasksForDelete, (st) => st._id === rootTaskId)) {
      const rootDoc = await getDocById(ctx, 'tasks', rootTaskId)
      if (rootDoc) await deleteTaskWithAttachments(ctx, rootTaskId as Id<'tasks'>)
    }
    if (writeTask._id !== rootTaskId && !some(seriesTasksForDelete, (st) => st._id === writeTask._id)) {
      const strayDoc = await getDocById(ctx, 'tasks', writeTask._id)
      if (strayDoc) await deleteTaskWithAttachments(ctx, writeTask._id as Id<'tasks'>)
    }
  } else {
    await deleteTaskWithAttachments(ctx, writeTask._id as Id<'tasks'>)
  }
  await scheduleTaskDomainEvent(ctx, user._id, 'task_deleted', args.eventTaskId, { scope: 'full' })
  return writeTask
}

const OCCURRENCE_SLOT_EXECUTE = {
  [`${SERIES_SLOT_WRITE.split}:${SERIES_ADVANCE.stay}`]: 'split',
  [`${SERIES_SLOT_WRITE.detach}:${SERIES_ADVANCE.stay}`]: 'detach',
  [`${SERIES_SLOT_WRITE.materialize}:${SERIES_ADVANCE.peel}`]: 'peel',
  [`${SERIES_SLOT_WRITE.materialize}:${SERIES_ADVANCE.stay}`]: 'materialize',
} as const

type OccurrenceSlotExecute = (typeof OCCURRENCE_SLOT_EXECUTE)[keyof typeof OCCURRENCE_SLOT_EXECUTE]

const occurrenceSlotExecute = (classified: {
  slotAction: SeriesSlotWrite
  seriesAdvance: SeriesAdvance
}): OccurrenceSlotExecute | undefined =>
  get(OCCURRENCE_SLOT_EXECUTE, `${get(classified, 'slotAction')}:${get(classified, 'seriesAdvance')}`)

export const applyOccurrenceSlotWrite = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: {
    action: OccurrenceSlotWriteAction
    writeTarget: OccurrenceWriteTarget
    slotMs?: number
    thisAndFollowing?: boolean
    fieldUpdates?: SeriesFieldUpdates
    imageStorageId?: Id<'_storage'> | null
    eventTaskId?: string
  },
): Promise<Doc<'tasks'> | null> => {
  const { action, writeTarget } = args
  const { loadedTask, writeTask, seriesTasks, rootTaskId } = writeTarget
  const nowMs = Date.now()
  const writeDomain = fromConvexTask(writeTask)

  if (action === 'delete') {
    if (typeof args.slotMs !== 'number') return null
    if (!get(seriesState(writeDomain, nowMs), 'recurrenceOn')) return null
    return await materialize(ctx, user, writeTask, seriesTasks, args.slotMs, 'deleted', {
      eventTaskId: args.eventTaskId,
    })
  }

  const loadedSlot =
    loadedTask._id !== writeTask._id && (action !== 'complete' || loadedTask.status === 'active')
      ? materializedOccurrenceSlot(loadedTask)
      : undefined
  const slotMs = args.slotMs ?? loadedSlot ?? get(writeTask, 'dueTime')
  if (typeof slotMs !== 'number') return null

  const classified = classifySeriesSlotWrite({
    action,
    thisAndFollowing: args.thisAndFollowing === true,
    head: writeDomain,
    slotMs,
    nowMs,
    liveHeadSlotMs: get(writeTask, 'dueTime'),
  })
  if (!classified) return null

  const execute = occurrenceSlotExecute(classified)
  if (execute === 'split') {
    return await split(ctx, user, writeTask, slotMs, args.fieldUpdates ?? {}, args.imageStorageId)
  }
  if (execute === 'detach') {
    return await detach(ctx, user, writeTask, slotMs, args.fieldUpdates ?? {}, args.imageStorageId)
  }
  if (execute !== 'peel' && execute !== 'materialize') return null

  const inferredMemberSlot = typeof args.slotMs !== 'number' && typeof loadedSlot === 'number'

  if (action === 'complete' && execute === 'materialize') {
    const existingCompleted = find(
      seriesTasksByMaterializedSlot(seriesTasks).get(slotMs),
      (seriesTask) => seriesTask.status === 'completed',
    )
    if (existingCompleted) return existingCompleted
  }

  if (
    action === 'complete' &&
    !inferredMemberSlot &&
    get(seriesState(writeDomain, nowMs), 'kind') === SERIES_KIND.karineActive &&
    isTrackingEnabledForSeries(writeTask, seriesTasks)
  ) {
    assertSlotCompletable({
      headTask: writeTask,
      seriesTasks,
      occurrenceDueTime: slotMs,
      nowMs,
    })
  }

  if (execute === 'peel') {
    return await peel(ctx, user, writeTask, rootTaskId, slotMs, action === 'complete' ? 'complete' : 'archive')
  }

  const materializedMemberTask =
    loadedTask._id !== writeTask._id && materializedOccurrenceSlot(loadedTask) === slotMs ? loadedTask : undefined

  if (action === 'complete') {
    return await materialize(ctx, user, writeTask, seriesTasks, slotMs, 'completed', {
      completedAt: nowMs,
      ...(materializedMemberTask ? { materializedMemberTask } : {}),
    })
  }
  return await materialize(
    ctx,
    user,
    writeTask,
    seriesTasks,
    slotMs,
    'archived',
    materializedMemberTask ? { materializedMemberTask } : {},
  )
}

const getDirectActiveSuccessors = async (ctx: MutationCtx, task: Doc<'tasks'>) => {
  const rootTaskId = task.recurrence?.rootTaskId ?? task._id
  const seriesTasks = await getSeriesTasks(ctx, rootTaskId)
  return filter(
    seriesTasks,
    (seriesTask) =>
      seriesTask.status === 'active' &&
      seriesTask.recurrence?.previousTaskId === task._id &&
      seriesTask._id !== task._id,
  )
}

const reversePeel = async (ctx: MutationCtx, user: Doc<'users'>, task: Doc<'tasks'>) => {
  const normalizedRecurrence = normalizeRecurrence(task.recurrence)
  if (!normalizedRecurrence?.rrule) return null

  const directActiveSuccessors = await getDirectActiveSuccessors(ctx, task)
  for (const successor of directActiveSuccessors) {
    await deleteTaskWithAttachments(ctx, successor._id)
  }

  await ctx.db.patch(
    task._id,
    withUpdatedAt({
      status: 'active',
      completedAt: undefined,
      recurrence: toDomainRecurrenceWrite(
        {
          ...normalizedRecurrence,
          isActive: true,
          endAt: undefined,
          previousTaskId:
            normalizedRecurrence.rootTaskId === task._id ? undefined : normalizedRecurrence.previousTaskId,
          rootTaskId: normalizedRecurrence.rootTaskId ?? task._id,
        },
        task.dueTime,
      ),
    }),
  )
  await scheduleTaskDomainEvent(ctx, user._id, 'task_uncompleted', String(task._id), { branch: 'reactivate_series' })
  return await ctx.db.get(task._id)
}

const cleanupMaterializedOccurrenceOnUncomplete = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  task: Doc<'tasks'>,
  eventTaskId: string,
) => {
  let parentTask: Doc<'tasks'> | null = null
  if (task.recurrence?.previousTaskId) {
    try {
      parentTask = (await getDocById(ctx, 'tasks', task.recurrence.previousTaskId)) ?? null
    } catch {
      parentTask = null
    }
  }

  const rootId = task.recurrence?.rootTaskId ?? parentTask?.recurrence?.rootTaskId ?? parentTask?._id
  if (rootId && typeof task.originalOccurrenceDueTime === 'number') {
    const seriesTasks = await getSeriesTasks(ctx, rootId)
    await clearUnownedSlotExceptionsFromSeries(ctx, seriesTasks, rootId, task.originalOccurrenceDueTime, task._id)
  }

  await deleteTaskWithAttachments(ctx, task._id)
  await scheduleTaskDomainEvent(ctx, user._id, 'task_uncompleted', eventTaskId, { branch: 'delete_materialized' })
  return parentTask ? await ctx.db.get(parentTask._id) : null
}

/** The row an Uncomplete undoes: the named row, or with a slot, the completed row at that slot of its Series. */
export const findUncompleteRow = async (
  ctx: MutationCtx,
  task: Doc<'tasks'>,
  slotMs: number | undefined,
): Promise<Doc<'tasks'>> => {
  if (slotMs === undefined) return task
  const rootTaskId = String(task.recurrence?.rootTaskId ?? task._id)
  const seriesTasks = await getSeriesTasks(ctx, rootTaskId)
  const completedAtSlot = filter(
    seriesTasksByMaterializedSlot(seriesTasks).get(slotMs),
    (seriesTask) => seriesTask.status === 'completed',
  )
  const materializedCompleted = find(
    completedAtSlot,
    (seriesTask) => String(seriesTask._id) !== rootTaskId || typeof seriesTask.originalOccurrenceDueTime === 'number',
  )
  if (!materializedCompleted) throw new Error('Task not found')
  return materializedCompleted
}

/** `task` is the row from `findUncompleteRow`. */
export const uncompleteSeriesOccurrence = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: {
    task: Doc<'tasks'>
    eventTaskId: string
  },
): Promise<Doc<'tasks'> | null | undefined> => {
  const { task } = args
  const normalizedRecurrence = normalizeRecurrence(task.recurrence)
  if (
    normalizedRecurrence?.rrule &&
    task.status === 'completed' &&
    (typeof normalizedRecurrence.endAt === 'number' || normalizedRecurrence.rootTaskId === task._id)
  ) {
    return await reversePeel(ctx, user, task)
  }

  if (task.originalOccurrenceDueTime && task.recurrence?.previousTaskId) {
    return await cleanupMaterializedOccurrenceOnUncomplete(ctx, user, task, args.eventTaskId)
  }

  return undefined
}

export const pauseForUserInner = async (ctx: MutationCtx, user: Doc<'users'>, taskId: string) => {
  const task = await findById(ctx, taskId)
  if (!task) throw new Error('Task not found')
  await assertOwnerCanWriteTask(ctx, user, task)
  if (isGoogleExternalTask(task)) {
    throw new Error('Cannot pause Google Calendar synced habits')
  }

  const series = await loadSeries(ctx, taskId, task)
  if (!series) throw new Error('Task not found')
  const { members: seriesTasks, headTask, tracking } = series
  if (isArchivedHabitTask(task, seriesTasks)) throw new Error('Habit is archived')

  const recurrence = normalizeRecurrence(headTask.recurrence)
  if (!recurrence?.rrule) {
    throw new Error('Recurrence is not active')
  }
  const state = seriesState(fromConvexTask(headTask))
  if (!get(state, 'recurrenceOn')) {
    throw new Error('Recurrence is already paused')
  }
  if (get(state, 'kind') !== SERIES_KIND.karineActive) {
    throw new Error('Recurrence is not active')
  }
  if (!hasTracking(trackingFromConvexHabit(tracking))) {
    throw new Error('Recurrence tracking was never started')
  }

  const now = Date.now()
  const pausedTracking = toConvexTracking(closeOpenTrackingInterval(trackingFromConvexHabit(tracking), now))

  await ctx.db.patch(
    headTask._id,
    withUpdatedAt({
      recurrence: toDomainRecurrenceWrite({ ...recurrence, isActive: false }, headTask.dueTime),
      ...trackingWritePatch(pausedTracking),
    }),
  )
  await syncRecurrenceIsActiveAcrossSeriesMembers(ctx, seriesTasks, headTask._id, false)
  await syncHabitAcrossSeriesMembers(ctx, seriesTasks, headTask._id, pausedTracking)
  await scheduleTaskDomainEvent(ctx, user._id, 'habit_tracking_disabled', String(headTask._id), { branch: 'pause' })
  return await ctx.db.get(headTask._id)
}

export const reenableForUserInner = async (ctx: MutationCtx, user: Doc<'users'>, taskId: string) => {
  const task = await findById(ctx, taskId)
  if (!task) throw new Error('Task not found')
  await assertOwnerCanWriteTask(ctx, user, task)

  const series = await loadSeries(ctx, taskId, task)
  if (!series) throw new Error('Task not found')
  const { members: seriesTasks, headTask, tracking } = series
  if (isArchivedHabitTask(task, seriesTasks)) throw new Error('Habit is archived')
  const headState = seriesState(fromConvexTask(headTask))
  if (isGoogleExternalTask(headTask)) {
    throw new Error('Cannot re-enable Google Calendar synced habits')
  }

  const recurrence = normalizeRecurrence(headTask.recurrence)
  if (!recurrence?.rrule) {
    throw new Error('Recurrence is not present')
  }
  if (get(headState, 'recurrenceOn')) {
    throw new Error('Recurrence is not paused')
  }
  if (!hasTracking(trackingFromConvexHabit(tracking))) {
    throw new Error('Recurrence tracking was never started')
  }

  const now = Date.now()
  const reenabledTracking = toConvexTracking(openTrackingInterval(trackingFromConvexHabit(tracking), now))

  await ctx.db.patch(
    headTask._id,
    withUpdatedAt({
      recurrence: toDomainRecurrenceWrite({ ...recurrence, isActive: true }, headTask.dueTime),
      ...trackingWritePatch(reenabledTracking),
    }),
  )
  await syncRecurrenceIsActiveAcrossSeriesMembers(ctx, seriesTasks, headTask._id, true)
  await syncHabitAcrossSeriesMembers(ctx, seriesTasks, headTask._id, reenabledTracking)
  await scheduleTaskDomainEvent(ctx, user._id, 'habit_tracking_enabled', String(headTask._id), { branch: 'reenable' })
  return await ctx.db.get(headTask._id)
}
