import { assign, compact, difference, filter, get, includes, map, merge, omit, some, trim, union, uniq } from 'lodash'
import { parseCaptureTitle } from '@karine/task-logic/capture'
import { validate as validateRecurrenceRule } from '@karine/recurrence'
import { ExternalTaskSourceKind } from '@karine/types'
import {
  SERIES_KIND,
  addExceptionOccurrence,
  occurrenceWriteArgs,
  seriesState,
  type RecurrenceAttach,
} from '@karine/types/series'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { getUserTeamIds } from './auth'
import { scheduleTaskDomainEvent, type DomainEventProperties } from './productAnalytics'
import { fromConvexTask, materializedOccurrenceSlot, trackingWritePatch } from './taskDoc'
import {
  applyOccurrenceSlotWrite,
  archiveSeries,
  assertActiveRecurrenceHasDueTime,
  attachTrackingOnCreate,
  carryLeftoverExceptionDates,
  deleteSeries,
  getNextOccurrenceTime,
  isArchivedHabitTask,
  isSlotSuppressedForRecurrence,
  loadSeries,
  normalizeRecurrence,
  persistedTrackingConfig,
  resolveTrackingForAttach,
  shouldAssertActiveRecurrenceHasDueTimeOnUpdate,
  toDomainRecurrenceWrite,
  findUncompleteRow,
  uncompleteSeriesOccurrence,
  type SeriesContext,
} from './series'
import { seriesTasksByMaterializedSlot } from './seriesSlotMaps'
import { deriveTagsFromTitleForTeams, loadActiveTagEntriesForTeams } from './tagNlp'
import {
  assertAttachmentCountWithinCap,
  assertUserCanAttachStorageIds,
  buildAttachmentInputsFromStorageIds,
  dedupeStorageIds,
  insertAttachmentRowsForTask,
  syncPrimaryImageAttachmentMirror,
  syncTaskImageStorageIdMirror,
} from './taskAttachments'
import { assertUserCanSetTaskImageStorageId } from './taskImageAccess'
import { countCompleteWrite, countUncompleteWrite, watchComplete, watchUncomplete } from './habitCounting'
import {
  assertDelegateCanSetTagIds,
  assertListMemberCanCompleteRows,
  assertOwnerCanWriteTask,
  isTaskOwner,
  userCanDelegateEdit,
} from './taskShareAuthz'
import { recordDelegateFieldEditHistory, snapshotDelegateEditableFields } from './taskShare'
import { enqueueShareUpdateNotify } from './taskShareNotify'
import { scheduleListMemberCompleteNotify } from './listMemberCompleteNotify'
import { stampListActivity } from './listActivity'
import { getDocById } from './getDocById'

export { getUnarchiveScopeForTask, unarchiveForUserInner, type UnarchiveForUserArgs } from './taskUnarchive'

const withUpdatedAt = <T extends Record<string, unknown>>(fields: T) =>
  merge({}, fields, { updatedAt: Date.now() }) as T & { updatedAt: number }

const findById = async (ctx: MutationCtx, taskId: string) => {
  try {
    return await getDocById(ctx, 'tasks', taskId)
  } catch {
    return null
  }
}

const occurrenceWriteTargetFromSeries = (series: SeriesContext) => ({
  loadedTask: series.loadedTask,
  writeTask: series.writeTask,
  seriesTasks: series.members,
  rootTaskId: series.rootTaskId,
})

export type CreateForCurrentUserHandlerArgs = {
  title: string
  description?: string
  teamId: string
  parentId?: string
  tagIds?: string[]
  priority?: string
  dueTime?: number
  timezone?: string
  /** Refused when paused: a Series starts active, and Pause has its own write. */
  recurrence?: Omit<RecurrenceAttach, 'isActive'> & { isActive: boolean }
  imageStorageId?: Id<'_storage'>
  attachmentStorageIds?: Id<'_storage'>[]
  /** Phone-generated Create id. A Task this owner already has for that id is returned unchanged. */
  createId?: string
}

/** Who asked for a Task write. */
export type TaskWriteOrigin = 'mcp' | 'google_sync' | 'unknown'

export type CreateForUserInnerArgs = CreateForCurrentUserHandlerArgs & {
  taskWriteOrigin?: TaskWriteOrigin
}

export type TaskRecurrenceUpdateInput = {
  rrule: string
  exceptionOccurrences?: number[]
  /** Deprecated (ADR-0016): accepted for stale clients and promoted to Exception Occurrences on write. Remove with the schema narrow. */
  exceptionDates?: number[]
  timezone: string
  endAt?: number
  isActive: boolean
  previousTaskId?: string
  rootTaskId?: string
}

export type UpdateForCurrentUserHandlerArgs = {
  taskId: string
  occurrenceDueTime?: number
  updateAllNext?: boolean
  title?: string
  description?: string
  status?: string
  priority?: string
  teamId?: string
  parentId?: string
  tagIds?: string[]
  /** Tags to add to, or take off, the ones the written row has (MCP `update_tasks`); they become `tagIds`. */
  addTagIds?: string[]
  removeTagIds?: string[]
  dueTime?: number | null
  endTime?: number | null
  completedAt?: number | null
  /** Deprecated (ADR-0016): accepted for stale clients, never persisted. Remove with the schema narrow. */
  isTemplate?: boolean
  recurrence?: TaskRecurrenceUpdateInput | null
  imageStorageId?: Id<'_storage'> | null
  taskWriteOrigin?: TaskWriteOrigin
}

export type ArchiveForCurrentUserHandlerArgs = {
  taskId: string
  occurrenceDueTime?: number
  archiveAllNext?: boolean
}

export type MarkAsCompletedHandlerArgs = {
  taskId: string
  occurrenceDueTime?: number
}

export type DeleteForCurrentUserHandlerArgs = {
  taskId: string
  occurrenceDueTime?: number
  deleteAllNext?: boolean
}

export type MarkAsUncompletedHandlerArgs = {
  taskId: string
  occurrenceDueTime?: number
}

export type SkipNextOccurrenceHandlerArgs = {
  taskId: string
  occurrenceDueTime?: number
}

type RecurrencePatchArg = NonNullable<UpdateForCurrentUserHandlerArgs['recurrence']>

const resolveKarineSeriesRecurrenceState = async (ctx: MutationCtx, task: Doc<'tasks'>) => {
  const series = await loadSeries(ctx, String(task._id), task)
  if (!series) throw new Error('Task not found')
  const { headTask, rootTaskId, members: seriesTasks } = series
  const isArchivedSeries = isArchivedHabitTask(task, seriesTasks)
  const headDomain = fromConvexTask(headTask)
  const taskDomain = fromConvexTask(task)
  const state = seriesState(headDomain)
  const isKarineHabitSeries = get(state, 'karineOwned')
  const isGoogleSeries =
    get(headDomain, ['externalSource', 'kind']) === ExternalTaskSourceKind.GoogleEvent ||
    get(taskDomain, ['externalSource', 'kind']) === ExternalTaskSourceKind.GoogleEvent

  return {
    headTask,
    rootTaskId,
    isSeriesHeadEdit: task._id === rootTaskId,
    hadKarineSeries: isKarineHabitSeries,
    isGoogleSeries,
    isArchivedSeries,
    seriesIsActive: isKarineHabitSeries && get(state, 'recurrenceOn'),
    seriesIsPaused: isKarineHabitSeries && get(state, 'kind') === SERIES_KIND.karinePaused,
    isDetachedExceptionOccurrence:
      isKarineHabitSeries &&
      get(state, 'recurrenceOn') &&
      task._id !== rootTaskId &&
      task.recurrence?.isActive === false &&
      !!task.recurrence?.previousTaskId,
  }
}

const clearsDueAndRecurrence = (patch: { dueTime?: number | null; recurrence?: unknown }): boolean =>
  get(patch, 'dueTime') === null && get(patch, 'recurrence') === null

const assertRecurrencePatchDoesNotPauseOrReenableViaUpdate = async (
  ctx: MutationCtx,
  task: Doc<'tasks'>,
  recurrencePatch: RecurrencePatchArg | null,
) => {
  const {
    seriesIsActive,
    seriesIsPaused,
    hadKarineSeries,
    isSeriesHeadEdit,
    isDetachedExceptionOccurrence,
    isArchivedSeries,
    isGoogleSeries,
    headTask,
  } = await resolveKarineSeriesRecurrenceState(ctx, task)

  if (isArchivedSeries) {
    throw new Error('Habit is archived')
  }

  if (isGoogleSeries) {
    if (recurrencePatch === null) {
      throw new Error('Pause must use pauseForUserInner')
    }
    const normalizedPatch = normalizeRecurrence(recurrencePatch)!
    if (normalizedPatch.isActive === false) {
      throw new Error('Pause must use pauseForUserInner')
    }
    if (headTask.recurrence?.isActive === false) {
      throw new Error('Re-enable must use reenableForUserInner')
    }
    return
  }

  if (!hadKarineSeries) return

  if (recurrencePatch === null) {
    if (isDetachedExceptionOccurrence) return
    if (seriesIsActive) throw new Error('Pause must use pauseForUserInner')
    throw new Error('Cannot clear Recurrence on a Karine Series')
  }

  const normalizedPatch = normalizeRecurrence(recurrencePatch)!
  const wouldPause = normalizedPatch.isActive === false

  if (wouldPause && !isDetachedExceptionOccurrence) {
    if (seriesIsActive) throw new Error('Pause must use pauseForUserInner')
    if (seriesIsPaused && !isSeriesHeadEdit) throw new Error('Pause must use pauseForUserInner')
  }
  if (seriesIsPaused && normalizedPatch.isActive !== false) {
    throw new Error('Re-enable must use reenableForUserInner')
  }
}

const resolveCreateCaptureNlp = async (
  ctx: MutationCtx,
  teamIds: string[],
  args: CreateForUserInnerArgs,
): Promise<{
  persistedTitle: string
  derivedTagIds: string[]
  nlpPriority?: string
  nlpDueTime?: number
  nlpRecurrence?: RecurrenceAttach
}> => {
  // A synced event's title is kept as it is, never read as Capture NLP.
  if (args.taskWriteOrigin === 'google_sync') {
    return {
      persistedTitle: trim(args.title) || 'Untitled',
      derivedTagIds: [],
    }
  }

  const tagCatalog = await loadActiveTagEntriesForTeams(ctx, teamIds)
  const timezone = trim(args.timezone ?? '')
  const parsed = parseCaptureTitle(args.title, tagCatalog, {
    now: Date.now(),
    ...(timezone !== '' ? { timezone } : {}),
  })
  const nlpRecurrence: RecurrenceAttach | undefined =
    parsed.recurrenceRrule && timezone !== ''
      ? {
          rrule: parsed.recurrenceRrule,
          timezone,
          isActive: true,
        }
      : undefined

  return {
    persistedTitle: parsed.cleanedTitle || 'Untitled',
    derivedTagIds: parsed.tagIds,
    ...(parsed.priority ? { nlpPriority: parsed.priority } : {}),
    ...(parsed.dueTimeMs !== undefined ? { nlpDueTime: parsed.dueTimeMs } : {}),
    ...(nlpRecurrence ? { nlpRecurrence } : {}),
  }
}

const findTaskByCreateId = async (ctx: MutationCtx, ownerId: string, createId: string | undefined) => {
  const id = trim(createId ?? '')
  if (id === '') return null
  return await ctx.db
    .query('tasks')
    .withIndex('by_ownerId_and_createId', (q) => q.eq('ownerId', ownerId).eq('createId', id))
    .first()
}

export const createForUserInner = async (ctx: MutationCtx, user: Doc<'users'>, args: CreateForUserInnerArgs) => {
  const rememberedCreateId = trim(args.createId ?? '')
  const existing = await findTaskByCreateId(ctx, user._id as string, rememberedCreateId)
  if (existing) return existing

  const teamIds = await getUserTeamIds(ctx, user._id)
  if (!includes(teamIds, args.teamId)) throw new Error('Access denied')

  const { persistedTitle, derivedTagIds, nlpPriority, nlpDueTime, nlpRecurrence } = await resolveCreateCaptureNlp(
    ctx,
    teamIds,
    args,
  )
  const baseTagIds = args.tagIds ?? []
  const mergedTagIds = uniq([...baseTagIds, ...derivedTagIds])
  const mergedPriority = args.priority ?? nlpPriority ?? 'Neutral'
  const mergedDueTime = args.dueTime ?? nlpDueTime
  const mergedRecurrence = args.recurrence ?? nlpRecurrence

  if (mergedRecurrence?.isActive === false) {
    throw new Error('Pause must use pauseForUserInner')
  }

  if (mergedRecurrence && mergedDueTime === undefined) {
    throw new Error('recurrence requires a dueTime')
  }

  if (mergedRecurrence && !validateRecurrenceRule(mergedRecurrence.rrule).ok) {
    throw new Error('Invalid recurrence rule')
  }

  const rawAttachmentStorageIds = args.attachmentStorageIds ?? []
  const attachmentStorageIds =
    rawAttachmentStorageIds.length > 0
      ? dedupeStorageIds(
          args.imageStorageId ? [...rawAttachmentStorageIds, args.imageStorageId] : rawAttachmentStorageIds,
        )
      : []
  if (attachmentStorageIds.length > 0) {
    assertAttachmentCountWithinCap(0, attachmentStorageIds.length)
    await assertUserCanAttachStorageIds(ctx, user._id, attachmentStorageIds)
  } else if (args.imageStorageId) {
    await assertUserCanSetTaskImageStorageId(ctx, user._id, args.imageStorageId)
  }

  const mirroredImageStorageId = attachmentStorageIds.length > 0 ? undefined : args.imageStorageId

  const now = Date.now()
  const taskId = await ctx.db.insert(
    'tasks',
    assign(
      {
        title: persistedTitle,
        description: args.description,
        status: 'active',
        priority: mergedPriority,
        ownerId: user._id,
        teamId: args.teamId,
        tagIds: mergedTagIds.length > 0 ? mergedTagIds : undefined,
        dueTime: mergedDueTime,
        imageStorageId: mirroredImageStorageId,
        updatedAt: now,
      },
      rememberedCreateId !== '' ? { createId: rememberedCreateId } : {},
    ),
  )

  if (attachmentStorageIds.length > 0) {
    await insertAttachmentRowsForTask(ctx, taskId, buildAttachmentInputsFromStorageIds(attachmentStorageIds), 0)
    await syncTaskImageStorageIdMirror(ctx, taskId)
  } else if (args.imageStorageId) {
    await syncPrimaryImageAttachmentMirror(ctx, taskId, args.imageStorageId)
  }

  if (mergedRecurrence) {
    await ctx.db.patch(
      taskId,
      withUpdatedAt({
        recurrence: toDomainRecurrenceWrite(
          {
            ...mergedRecurrence,
            exceptionOccurrences: [],
            rootTaskId: taskId,
            previousTaskId: undefined,
          },
          mergedDueTime,
        ),
        ...trackingWritePatch(attachTrackingOnCreate()),
      }),
    )
  }

  if (args.taskWriteOrigin) {
    await scheduleTaskDomainEvent(ctx, user._id, 'task_created', taskId as string, {
      task_write_origin: args.taskWriteOrigin,
    })
  } else {
    await scheduleTaskDomainEvent(ctx, user._id, 'task_created', taskId as string)
  }
  await stampListActivity(ctx, [args.teamId])

  return await ctx.db.get(taskId)
}

export type CreateWebSubtaskArgs = {
  parentId: string
  title: string
  createId: string
}

export const createWebSubtaskForOwner = async (ctx: MutationCtx, user: Doc<'users'>, args: CreateWebSubtaskArgs) => {
  const title = trim(args.title)
  if (title === '') throw new Error('Title is required')
  const createId = trim(args.createId)
  if (createId === '') throw new Error('createId is required')

  const existing = await findTaskByCreateId(ctx, user._id as string, createId)
  if (existing) return existing

  const parent = await findById(ctx, args.parentId)
  if (!parent) throw new Error('Task not found')
  const { teamIds } = await assertOwnerCanWriteTask(ctx, user, parent)

  const { persistedTitle, derivedTagIds, nlpPriority, nlpDueTime, nlpRecurrence } = await resolveCreateCaptureNlp(
    ctx,
    teamIds,
    { title, teamId: parent.teamId },
  )
  if (nlpRecurrence && nlpDueTime === undefined) {
    throw new Error('recurrence requires a dueTime')
  }
  if (nlpRecurrence && !validateRecurrenceRule(nlpRecurrence.rrule).ok) {
    throw new Error('Invalid recurrence rule')
  }

  const now = Date.now()
  const taskId = await ctx.db.insert(
    'tasks',
    assign(
      {
        title: persistedTitle,
        status: 'active',
        priority: nlpPriority ?? 'Neutral',
        ownerId: parent.ownerId,
        teamId: parent.teamId,
        parentId: String(parent._id),
        createId,
        updatedAt: now,
      },
      derivedTagIds.length > 0 ? { tagIds: derivedTagIds } : {},
      nlpDueTime !== undefined ? { dueTime: nlpDueTime } : {},
      nlpRecurrence ? { recurrence: nlpRecurrence } : {},
    ),
  )

  await scheduleTaskDomainEvent(ctx, user._id, 'task_created', taskId as string)
  await stampListActivity(ctx, [parent.teamId])
  return await ctx.db.get(taskId)
}

/** Turns `addTagIds` / `removeTagIds` into `tagIds` on top of the Tags `row` has: the row the write lands on. */
const withTagEdits = (args: UpdateForCurrentUserHandlerArgs, row: Doc<'tasks'>): UpdateForCurrentUserHandlerArgs => {
  if (args.addTagIds === undefined && args.removeTagIds === undefined) return args
  const { addTagIds = [], removeTagIds = [], ...rest } = args
  return { ...rest, tagIds: difference(union(args.tagIds ?? row.tagIds ?? [], addTagIds), removeTagIds) }
}

export const updateForUserInner = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  requestedArgs: UpdateForCurrentUserHandlerArgs,
) => {
  let args = requestedArgs
  const updatedEventExtra = (branch: string): DomainEventProperties =>
    args.taskWriteOrigin ? { task_write_origin: args.taskWriteOrigin, branch } : { branch }

  const task = await findById(ctx, args.taskId)
  if (!task) throw new Error('Task not found')

  const teamIds = await getUserTeamIds(ctx, user._id)
  const owner = isTaskOwner(user._id as string, task)

  if (!owner) {
    if (!(await userCanDelegateEdit(ctx, user._id as string, task))) {
      throw new Error('Access denied')
    }

    const ownerOnlyFields = [
      'status',
      'priority',
      'teamId',
      'parentId',
      'completedAt',
      'isTemplate',
      'recurrence',
      'imageStorageId',
      'updateAllNext',
    ] as const
    if (some(ownerOnlyFields, (field) => get(args, field) !== undefined)) {
      throw new Error('Access denied')
    }
    if (args.occurrenceDueTime !== undefined) {
      throw new Error('Access denied')
    }
    args = withTagEdits(args, task)

    const patch: Record<string, unknown> = {}
    const beforeFields = snapshotDelegateEditableFields(task)
    if (args.title !== undefined) {
      const { cleanedTitle, tagIds: derivedTagIds } = await deriveTagsFromTitleForTeams(ctx, teamIds, args.title)
      const persistedTitle = cleanedTitle || 'Untitled'
      const baseTagIds = args.tagIds !== undefined ? args.tagIds : (task.tagIds ?? [])
      const mergedTagIds = uniq([...baseTagIds, ...derivedTagIds])
      await assertDelegateCanSetTagIds(ctx, user._id as string, task, mergedTagIds)
      patch.title = persistedTitle
      patch.tagIds = mergedTagIds
    } else {
      if (args.tagIds !== undefined) {
        await assertDelegateCanSetTagIds(ctx, user._id as string, task, args.tagIds)
      }
      if (args.description !== undefined) patch.description = args.description
      if (args.dueTime !== undefined) patch.dueTime = args.dueTime === null ? undefined : args.dueTime
      if (args.endTime !== undefined) patch.endTime = args.endTime === null ? undefined : args.endTime
      if (args.tagIds !== undefined) patch.tagIds = args.tagIds.length > 0 ? args.tagIds : undefined
    }

    await ctx.db.patch(task._id, withUpdatedAt(patch))
    const updatedTask = await ctx.db.get(task._id)
    if (updatedTask) {
      const changedFieldCount = await recordDelegateFieldEditHistory(ctx, {
        task,
        actorUserId: user._id as string,
        before: beforeFields,
        after: snapshotDelegateEditableFields(updatedTask),
      })
      if (changedFieldCount > 0) {
        await enqueueShareUpdateNotify(ctx, {
          ownerUserId: task.ownerId,
          taskId: task._id,
          eventType: 'field_edit',
          incrementBy: changedFieldCount,
        })
      }
    }
    await scheduleTaskDomainEvent(ctx, user._id, 'task_updated', String(task._id), updatedEventExtra('delegate_patch'))
    await stampListActivity(ctx, [task.teamId])
    return updatedTask
  }

  if (!includes(teamIds, task.teamId)) throw new Error('Access denied')

  if (args.imageStorageId !== undefined && args.imageStorageId !== null) {
    await assertUserCanSetTaskImageStorageId(ctx, user._id, args.imageStorageId, task.imageStorageId)
  }

  if (args.teamId !== undefined && args.teamId !== task.teamId) {
    if (!includes(teamIds, args.teamId)) throw new Error('Access denied to target team')
  }

  const occurrenceDueTime = args.occurrenceDueTime
  let writeTask = task
  if (typeof occurrenceDueTime !== 'number') {
    const recurrence = normalizeRecurrence(task.recurrence)
    if (get(recurrence, 'rootTaskId') === String(task._id)) {
      const series = await loadSeries(ctx, String(task._id), task)
      const liveHead = get(series, 'headTask')
      if (liveHead && get(liveHead, '_id') !== task._id) {
        writeTask = liveHead
      }
    }
  }
  args = withTagEdits(args, writeTask)

  if (shouldAssertActiveRecurrenceHasDueTimeOnUpdate(args)) {
    const effectiveDueTime =
      args.dueTime !== undefined ? (args.dueTime === null ? undefined : args.dueTime) : writeTask.dueTime
    const effectiveRecurrence =
      args.recurrence !== undefined
        ? args.recurrence === null
          ? undefined
          : normalizeRecurrence(args.recurrence)
        : normalizeRecurrence(writeTask.recurrence)
    assertActiveRecurrenceHasDueTime(effectiveRecurrence, effectiveDueTime)
  }

  let argsForFields: UpdateForCurrentUserHandlerArgs = args
  if (args.title !== undefined) {
    const { cleanedTitle, tagIds: derivedTagIds } = await deriveTagsFromTitleForTeams(ctx, teamIds, args.title)
    const persistedTitle = cleanedTitle || 'Untitled'
    const baseTagIds = args.tagIds !== undefined ? args.tagIds : (writeTask.tagIds ?? [])
    const merged = uniq([...baseTagIds, ...derivedTagIds])
    argsForFields = { ...args, title: persistedTitle, tagIds: merged }
  }

  const fieldUpdates: Record<string, unknown> = omit(argsForFields, [
    'taskId',
    'occurrenceDueTime',
    'updateAllNext',
    'parentId',
    // Deprecated (ADR-0016): never persisted; drop the arg with the schema narrow.
    'isTemplate',
  ])

  if (argsForFields.recurrence !== undefined && !clearsDueAndRecurrence(args)) {
    await assertRecurrencePatchDoesNotPauseOrReenableViaUpdate(ctx, writeTask, argsForFields.recurrence)
  }

  if (typeof occurrenceDueTime === 'number') {
    const series = await loadSeries(ctx, String(task._id), task)
    if (series) {
      const saved = await applyOccurrenceSlotWrite(ctx, user, {
        action: 'update',
        writeTarget: occurrenceWriteTargetFromSeries(series),
        slotMs: occurrenceDueTime,
        thisAndFollowing: args.updateAllNext === true,
        fieldUpdates,
        imageStorageId: args.imageStorageId,
      })
      if (saved) {
        await stampListActivity(ctx, [task.teamId, args.teamId])
        await scheduleTaskDomainEvent(
          ctx,
          user._id,
          'task_updated',
          String(saved._id ?? task._id),
          updatedEventExtra(args.updateAllNext === true ? 'split_future' : 'detach_occurrence'),
        )
        return saved
      }
    }
  }

  const patch: Record<string, unknown> = {}
  if (argsForFields.title !== undefined) patch.title = argsForFields.title
  if (args.description !== undefined) patch.description = args.description
  if (args.status !== undefined) patch.status = args.status
  if (args.priority !== undefined) patch.priority = args.priority
  if (args.teamId !== undefined) patch.teamId = args.teamId
  if (args.title !== undefined) {
    patch.tagIds = argsForFields.tagIds
  } else if (args.tagIds !== undefined) {
    patch.tagIds = args.tagIds
  }
  if (args.dueTime !== undefined) patch.dueTime = args.dueTime ?? undefined
  if (args.endTime !== undefined) patch.endTime = args.endTime ?? undefined
  if (args.completedAt !== undefined) patch.completedAt = args.completedAt ?? undefined
  let trackingToSyncAcrossSeries: ReturnType<typeof resolveTrackingForAttach> | undefined
  if (args.recurrence !== undefined) {
    if (!clearsDueAndRecurrence(args)) {
      await assertRecurrencePatchDoesNotPauseOrReenableViaUpdate(ctx, writeTask, args.recurrence)
    }

    if (args.recurrence === null) {
      patch.recurrence = undefined
    } else {
      const normalizedRecurrencePatch = normalizeRecurrence(args.recurrence)!
      const effectiveDueTimeForRecurrence =
        args.dueTime !== undefined ? (args.dueTime === null ? undefined : args.dueTime) : writeTask.dueTime
      // Series links come from the stored row, never the client: a foreign rootTaskId would graft this task onto
      // another user's Series and pull it into their series-wide writes.
      const storedRootTaskId = writeTask.recurrence?.rootTaskId
      const claimedRootTaskId = normalizedRecurrencePatch.rootTaskId
      patch.recurrence = toDomainRecurrenceWrite(
        carryLeftoverExceptionDates(
          {
            ...normalizedRecurrencePatch,
            rootTaskId:
              storedRootTaskId ?? (claimedRootTaskId === String(writeTask._id) ? claimedRootTaskId : undefined),
            previousTaskId: writeTask.recurrence?.previousTaskId,
          },
          writeTask.recurrence,
        ),
        effectiveDueTimeForRecurrence,
      )

      if (
        get(fromConvexTask(writeTask), ['externalSource', 'kind']) !== ExternalTaskSourceKind.GoogleEvent &&
        normalizedRecurrencePatch.isActive !== false
      ) {
        const nextTracking = resolveTrackingForAttach({
          existingHabit: persistedTrackingConfig(writeTask),
          head: fromConvexTask(writeTask),
        })
        assign(patch, trackingWritePatch(nextTracking))
        trackingToSyncAcrossSeries = nextTracking
      }
    }
  }
  const imageStorageIdUpdate = args.imageStorageId !== undefined

  await ctx.db.patch(writeTask._id, withUpdatedAt(patch))

  if (imageStorageIdUpdate) {
    await syncPrimaryImageAttachmentMirror(ctx, writeTask._id, args.imageStorageId, writeTask.imageStorageId)
    if (args.imageStorageId) {
      await ctx.db.patch(writeTask._id, withUpdatedAt({ imageStorageId: args.imageStorageId }))
    } else {
      await syncTaskImageStorageIdMirror(ctx, writeTask._id)
    }
  }

  if (
    trackingToSyncAcrossSeries &&
    get(fromConvexTask(writeTask), ['externalSource', 'kind']) !== ExternalTaskSourceKind.GoogleEvent
  ) {
    const series = await loadSeries(ctx, String(writeTask._id))
    if (series) {
      await attachTrackingOnCreate({
        ctx,
        seriesTasks: series.members,
        headTaskId: writeTask._id,
        tracking: trackingToSyncAcrossSeries,
      })
    }
  }
  await scheduleTaskDomainEvent(ctx, user._id, 'task_updated', String(writeTask._id), updatedEventExtra('patch'))
  await stampListActivity(ctx, [task.teamId, writeTask.teamId, args.teamId])
  return await ctx.db.get(writeTask._id)
}

export const archiveForUserInner = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: ArchiveForCurrentUserHandlerArgs,
) => {
  const { baseTaskId, slot: resolvedOccurrence } = occurrenceWriteArgs(args.taskId, args.occurrenceDueTime)
  const loadedTask = await findById(ctx, baseTaskId)
  if (!loadedTask) throw new Error('Task not found')

  const series = await loadSeries(ctx, baseTaskId, loadedTask)
  if (!series) throw new Error('Task not found')

  const { loadedTask: task, writeTask } = series

  await assertOwnerCanWriteTask(ctx, user, task)

  const writeRecurrenceEarly = normalizeRecurrence(writeTask.recurrence)
  if (
    writeTask.status === 'archived' &&
    !args.archiveAllNext &&
    !writeRecurrenceEarly?.rrule &&
    resolvedOccurrence === undefined
  ) {
    return writeTask
  }

  const archived = args.archiveAllNext
    ? await archiveSeries(ctx, user, {
        writeTarget: occurrenceWriteTargetFromSeries(series),
        slotMs: resolvedOccurrence,
        thisAndFollowing: true,
        eventTaskId: args.taskId,
      })
    : ((await applyOccurrenceSlotWrite(ctx, user, {
        action: 'archive',
        writeTarget: occurrenceWriteTargetFromSeries(series),
        slotMs: resolvedOccurrence,
      })) ??
      (await archiveSeries(ctx, user, {
        writeTarget: occurrenceWriteTargetFromSeries(series),
        eventTaskId: args.taskId,
      })))
  await stampListActivity(ctx, [task.teamId, writeTask.teamId])
  return archived
}

export const markAsCompletedForUserInner = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: MarkAsCompletedHandlerArgs,
) => {
  const { baseTaskId, slot: resolvedOccurrence } = occurrenceWriteArgs(args.taskId, args.occurrenceDueTime)
  const loadedTask = await findById(ctx, baseTaskId)
  if (!loadedTask) throw new Error('Task not found')

  const series = await loadSeries(ctx, baseTaskId, loadedTask)
  if (!series) throw new Error('Task not found')

  const { loadedTask: task, writeTask } = series

  const slotRows =
    resolvedOccurrence === undefined ? [] : seriesTasksByMaterializedSlot(series.members).get(resolvedOccurrence)
  await assertListMemberCanCompleteRows(ctx, user, [task, writeTask, ...(slotRows ?? [])])

  const writeDomain = fromConvexTask(writeTask)
  const writeState = seriesState(writeDomain, Date.now())
  const isRecurring = get(writeState, 'recurrenceOn')
  if (writeTask.status === 'completed' && !isRecurring) {
    return writeTask
  }
  const countingWatch = watchComplete(series)

  const completed = await applyOccurrenceSlotWrite(ctx, user, {
    action: 'complete',
    writeTarget: occurrenceWriteTargetFromSeries(series),
    slotMs: resolvedOccurrence,
  })
  if (!completed) {
    await ctx.db.patch(
      writeTask._id,
      withUpdatedAt({
        status: 'completed',
        completedAt: Date.now(),
      }),
    )
    await scheduleTaskDomainEvent(ctx, user._id, 'task_completed', String(writeTask._id), { branch: 'simple' })
  }
  await countCompleteWrite(ctx, countingWatch)
  await stampListActivity(ctx, [task.teamId, writeTask.teamId])
  await scheduleListMemberCompleteNotify(ctx, {
    teamId: writeTask.teamId,
    ownerId: writeTask.ownerId,
    actorUserId: String(user._id),
    taskId: String(writeTask._id),
    taskTitle: writeTask.title,
    kind: 'complete',
  })
  return completed ?? (await ctx.db.get(writeTask._id))
}

export const deleteForUserInner = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: DeleteForCurrentUserHandlerArgs,
) => {
  const { baseTaskId, slot: resolvedOccurrence } = occurrenceWriteArgs(args.taskId, args.occurrenceDueTime)
  const loadedTask = await findById(ctx, baseTaskId)
  if (!loadedTask) throw new Error('Task not found')

  const series = await loadSeries(ctx, baseTaskId, loadedTask)
  if (!series) throw new Error('Task not found')

  const { writeTask } = series

  await assertOwnerCanWriteTask(ctx, user, writeTask)

  if (args.deleteAllNext) {
    return await deleteSeries(ctx, user, {
      writeTarget: occurrenceWriteTargetFromSeries(series),
      slotMs: resolvedOccurrence,
      thisAndFollowing: true,
      eventTaskId: args.taskId,
    })
  }

  const deleted = await applyOccurrenceSlotWrite(ctx, user, {
    action: 'delete',
    writeTarget: occurrenceWriteTargetFromSeries(series),
    slotMs: resolvedOccurrence,
    eventTaskId: args.taskId,
  })
  if (deleted) return deleted

  return await deleteSeries(ctx, user, {
    writeTarget: occurrenceWriteTargetFromSeries(series),
    eventTaskId: args.taskId,
  })
}

export const uncompleteForUserInner = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: MarkAsUncompletedHandlerArgs,
) => {
  const { baseTaskId, slot: resolvedOccurrence } = occurrenceWriteArgs(args.taskId, args.occurrenceDueTime)
  const task = await findById(ctx, baseTaskId)
  if (!task) throw new Error('Task not found')

  const row = await findUncompleteRow(ctx, task, resolvedOccurrence)
  const series = await loadSeries(ctx, row._id, row)
  if (!series) throw new Error('Task not found')
  await assertListMemberCanCompleteRows(ctx, user, [task, row, series.writeTask])

  const countingWatch = watchUncomplete(series, [task, row])
  const seriesUncomplete = await uncompleteSeriesOccurrence(ctx, user, {
    task: row,
    eventTaskId: args.taskId,
  })
  if (seriesUncomplete === undefined) {
    await ctx.db.patch(
      task._id,
      withUpdatedAt({
        status: 'active',
        completedAt: undefined,
      }),
    )
    await scheduleTaskDomainEvent(ctx, user._id, 'task_uncompleted', String(task._id), { branch: 'simple' })
  }
  await countUncompleteWrite(ctx, countingWatch)
  await stampListActivity(ctx, [task.teamId, row.teamId])
  await scheduleListMemberCompleteNotify(ctx, {
    teamId: task.teamId,
    ownerId: task.ownerId,
    actorUserId: String(user._id),
    taskId: String(task._id),
    taskTitle: task.title,
    kind: 'uncomplete',
  })
  return seriesUncomplete !== undefined ? seriesUncomplete : await ctx.db.get(task._id)
}

export const skipOccurrenceForUserInner = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: SkipNextOccurrenceHandlerArgs,
) => {
  const task = await findById(ctx, args.taskId)
  if (!task) throw new Error('Task not found')

  await assertOwnerCanWriteTask(ctx, user, task)

  if (!task.recurrence) throw new Error('Task is not recurring')

  const normalizedRecurrence = normalizeRecurrence(task.recurrence)
  let skipTime = args.occurrenceDueTime
  if (skipTime === undefined && task.dueTime) {
    const series = await loadSeries(ctx, args.taskId, task)
    const seriesTasks = series?.members ?? [task]
    const completedDueTimes = new Set(
      compact(
        map(
          filter(seriesTasks, (s) => s.status === 'completed'),
          (s) => {
            const slot = materializedOccurrenceSlot(s)
            if (typeof slot === 'number') return slot
            if (typeof s.dueTime === 'number') return s.dueTime
            return undefined
          },
        ),
      ),
    )
    skipTime = getNextOccurrenceTime({
      dueTime: task.dueTime,
      recurrence: normalizedRecurrence!,
      afterTime: task.dueTime,
      completedDueTimes,
    })
  }
  if (!skipTime) throw new Error('No occurrence time to skip')

  if (isSlotSuppressedForRecurrence(normalizedRecurrence, skipTime)) {
    await scheduleTaskDomainEvent(ctx, user._id, 'task_skip_occurrence', String(task._id), { branch: 'no_op' })
    return await ctx.db.get(task._id)
  }

  await ctx.db.patch(
    task._id,
    withUpdatedAt({
      recurrence: toDomainRecurrenceWrite(
        {
          ...normalizedRecurrence!,
          exceptionOccurrences: addExceptionOccurrence(normalizedRecurrence!.exceptionOccurrences ?? [], skipTime),
        },
        task.dueTime,
      ),
    }),
  )
  await scheduleTaskDomainEvent(ctx, user._id, 'task_skip_occurrence', String(task._id), { branch: 'skipped' })
  return await ctx.db.get(task._id)
}
