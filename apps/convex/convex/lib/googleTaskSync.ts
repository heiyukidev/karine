import { seriesState } from '@karine/types/series'
import { compact, filter, flatMap, get, keys, map, merge, some, uniq, uniqBy } from 'lodash'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { matchesCalendarIdentity } from './googleEventIdentity'
import { scheduleDomainEvent, scheduleTaskDomainEvent } from './productAnalytics'
import { toDomainRecurrenceWrite } from './recurrence'
import { fromConvexTask, type ConvexRecurrenceDoc, type ConvexTaskDoc } from './taskDoc'
import { getDocById } from './getDocById'
import type { TaskWriteOrigin } from './taskWrite'

export { findByGoogleEventInner, getOriginalEventId, matchesCalendarIdentity } from './googleEventIdentity'
export type { FindByGoogleEventInnerArgs, FindByGoogleEventInnerResult } from './googleEventIdentity'

export type GoogleAdminTaskInsert = Record<string, unknown> & {
  ownerId?: string
  recurrence?: ConvexRecurrenceDoc
}

export type GoogleAdminTaskPatch = Record<string, unknown> & {
  status?: string
  teamId?: string
  ownerId?: string
  recurrence?: ConvexRecurrenceDoc
}

export type CreateAdminInnerArgs = {
  task: GoogleAdminTaskInsert
  taskWriteOrigin?: TaskWriteOrigin
}

export type UpdateAdminInnerArgs = {
  taskId: string
  patch: GoogleAdminTaskPatch
  cascadeStatus?: boolean
  cascadeTeamId?: boolean
  taskWriteOrigin?: TaskWriteOrigin
}

export type ArchiveByGoogleSeriesInnerArgs = {
  seriesId: string
  ownerId: string
  fallbackOwnerId?: string
  afterTimeMs: number
}

export type ReassignCalendarTasksHandlerArgs = {
  ownerId: string
  fallbackOwnerId?: string
  calendarId: string
  targetTeamId: string
  googleCalendarId?: string
}

export type UpsertInnerArgs = {
  task: GoogleAdminTaskInsert
}

const withUpdatedAt = <T extends Record<string, unknown>>(fields: T) =>
  merge({}, fields, { updatedAt: Date.now() }) as T & { updatedAt: number }

export const createAdminInner = async (ctx: MutationCtx, args: CreateAdminInnerArgs) => {
  const normalizedTask = merge(
    {},
    {
      ...args.task,
      recurrence: args.task.recurrence
        ? toDomainRecurrenceWrite(args.task.recurrence, get(args.task, 'dueTime') as number | undefined)
        : args.task.recurrence,
    },
    { updatedAt: Date.now() },
  )
  const id = await ctx.db.insert('tasks', normalizedTask as never)
  const ownerId = normalizedTask.ownerId as Id<'users'> | undefined
  if (ownerId) {
    const origin = args.taskWriteOrigin ?? 'google_sync'
    await scheduleTaskDomainEvent(ctx, ownerId, 'task_created', String(id), {
      task_write_origin: origin,
      source: origin,
    })
  }
  return await ctx.db.get(id)
}

export const updateAdminInner = async (ctx: MutationCtx, args: UpdateAdminInnerArgs) => {
  let task: ConvexTaskDoc | null = null
  try {
    task = await getDocById(ctx, 'tasks', args.taskId)
  } catch {
    task = null
  }
  if (!task) throw new Error(`Task not found: ${args.taskId}`)

  if (args.cascadeStatus && args.patch.status && task.status !== args.patch.status) {
    const children = await ctx.db
      .query('tasks')
      .withIndex('by_parentId', (q) => q.eq('parentId', task._id))
      .collect()
    for (const child of children) {
      await ctx.db.patch(child._id, withUpdatedAt({ status: args.patch.status }))
    }
  }

  if (args.cascadeTeamId && args.patch.teamId && task.teamId !== args.patch.teamId) {
    const children = await ctx.db
      .query('tasks')
      .withIndex('by_parentId', (q) => q.eq('parentId', task._id))
      .collect()
    for (const child of children) {
      await ctx.db.patch(child._id, withUpdatedAt({ teamId: args.patch.teamId }))
    }
  }

  const patch = withUpdatedAt({
    ...args.patch,
    recurrence: args.patch.recurrence
      ? toDomainRecurrenceWrite(
          args.patch.recurrence,
          (get(args.patch, 'dueTime') as number | undefined) ?? task.dueTime,
        )
      : args.patch.recurrence,
  })
  await ctx.db.patch(task._id as Id<'tasks'>, patch)
  const updated = await getDocById(ctx, 'tasks', task._id)
  const ownerId = (updated?.ownerId ?? task.ownerId) as Id<'users'>
  if (ownerId) {
    const origin = args.taskWriteOrigin ?? 'google_sync'
    await scheduleTaskDomainEvent(ctx, ownerId, 'task_updated', String(task._id), {
      task_write_origin: origin,
      branch: 'admin_patch',
    })
  }
  return updated
}

export const archiveByGoogleSeriesInner = async (ctx: MutationCtx, args: ArchiveByGoogleSeriesInnerArgs) => {
  const ownerCandidates = compact(uniq([args.ownerId, args.fallbackOwnerId]))
  const ownerTaskSets = await Promise.all(
    map(ownerCandidates, (oid) =>
      ctx.db
        .query('tasks')
        .withIndex('by_ownerId', (q) => q.eq('ownerId', oid))
        .collect(),
    ),
  )
  const ownerTasks = uniqBy(flatMap(ownerTaskSets), (t) => t._id as string)

  const targets = filter(ownerTasks, (t) => {
    if (t.status !== 'active') return false
    const matchesSeries =
      t.googleEvent?.recurringEventId === args.seriesId ||
      t.googleEvent?.eventId === args.seriesId ||
      t.googleEvent?.seriesId === args.seriesId
    if (!matchesSeries) return false
    const taskTime = t.dueTime ?? t.googleEvent?.originalStartTimeUnix ?? 0
    return taskTime > args.afterTimeMs
  })

  let count = 0
  for (const t of targets) {
    const recurrencePatch = t.recurrence
      ? toDomainRecurrenceWrite({ ...t.recurrence, isActive: false }, t.dueTime)
      : undefined
    await ctx.db.patch(
      t._id,
      withUpdatedAt({
        status: 'archived',
        ...(recurrencePatch && { recurrence: recurrencePatch }),
        ...(t.ownerId !== args.ownerId && { ownerId: args.ownerId }),
      }),
    )
    count++
  }
  await scheduleDomainEvent(ctx, {
    distinctId: args.ownerId,
    event: 'google_calendar_series_archived',
    properties: {
      series_id: args.seriesId,
      archived_task_count: count,
    },
  })
  return count
}

const reassignDescendants = async (
  ctx: MutationCtx,
  parentIds: string[],
  targetTeamId: string,
  targetOwnerId: string,
  visited: Set<string> = new Set(),
): Promise<number> => {
  const unvisited = filter(parentIds, (id) => !visited.has(id))
  if (unvisited.length === 0) return 0

  for (const id of unvisited) visited.add(id)

  const childSets = await Promise.all(
    map(unvisited, (pid) =>
      ctx.db
        .query('tasks')
        .withIndex('by_parentId', (q) => q.eq('parentId', pid))
        .collect(),
    ),
  )
  const allChildren = filter(flatMap(childSets), (c) => !visited.has(c._id as string))

  let count = 0
  const allChildIds: string[] = []
  for (const child of allChildren) {
    allChildIds.push(child._id as string)
    const patch: Record<string, unknown> = {}
    if (child.teamId !== targetTeamId) patch.teamId = targetTeamId
    if (child.ownerId !== targetOwnerId) patch.ownerId = targetOwnerId
    if (keys(patch).length > 0) {
      await ctx.db.patch(child._id, withUpdatedAt(patch))
      count++
    }
  }

  if (allChildIds.length > 0) {
    count += await reassignDescendants(ctx, allChildIds, targetTeamId, targetOwnerId, visited)
  }

  return count
}

export const reassignCalendarTasksHandler = async (ctx: MutationCtx, args: ReassignCalendarTasksHandlerArgs) => {
  const nowMs = Date.now()
  const ownerCandidates = compact(uniq([args.ownerId, args.fallbackOwnerId]))
  const ownerTaskSets = await Promise.all(
    map(ownerCandidates, (oid) =>
      ctx.db
        .query('tasks')
        .withIndex('by_ownerId', (q) => q.eq('ownerId', oid))
        .collect(),
    ),
  )
  const ownerTasks = uniqBy(flatMap(ownerTaskSets), (t) => t._id as string)

  const targets = filter(ownerTasks, (t) => {
    if (!matchesCalendarIdentity(t, args.calendarId, args.googleCalendarId)) return false
    if (t.teamId === args.targetTeamId) return false
    if (t.status === 'deleted') return false
    if (get(seriesState(fromConvexTask(t), nowMs), 'recurrenceOn')) {
      if (typeof t.recurrence?.endAt === 'number' && t.recurrence.endAt < nowMs) return false
      return true
    }
    const taskTime = t.dueTime ?? t.googleEvent?.originalStartTimeUnix ?? 0
    if (taskTime < nowMs) return false
    return true
  })

  for (const t of targets) {
    await ctx.db.patch(
      t._id,
      withUpdatedAt({
        teamId: args.targetTeamId,
        ...(t.ownerId !== args.ownerId && { ownerId: args.ownerId }),
      }),
    )
  }

  const alreadyMovedRoots = filter(ownerTasks, (t) => {
    if (!matchesCalendarIdentity(t, args.calendarId, args.googleCalendarId)) return false
    if (t.teamId !== args.targetTeamId) return false
    if (t.status === 'deleted') return false
    if (some(targets, (tgt) => tgt._id === t._id)) return false
    return true
  })

  let repairedRootCount = 0
  for (const t of alreadyMovedRoots) {
    if (t.ownerId !== args.ownerId) {
      await ctx.db.patch(t._id, withUpdatedAt({ ownerId: args.ownerId }))
      repairedRootCount++
    }
  }

  const seedIds = uniq([...map(targets, (t) => t._id as string), ...map(alreadyMovedRoots, (t) => t._id as string)])
  const descendantCount = await reassignDescendants(ctx, seedIds, args.targetTeamId, args.ownerId)

  return targets.length + repairedRootCount + descendantCount
}

export const upsertInner = async (ctx: MutationCtx, args: UpsertInnerArgs) => {
  const taskPayload = merge(
    {},
    {
      ...args.task,
      recurrence: args.task.recurrence
        ? toDomainRecurrenceWrite(args.task.recurrence, get(args.task, 'dueTime') as number | undefined)
        : args.task.recurrence,
    },
    { updatedAt: Date.now() },
  )
  const id = await ctx.db.insert('tasks', taskPayload as never)
  const ownerId = taskPayload.ownerId as Id<'users'> | undefined
  if (ownerId) {
    await scheduleTaskDomainEvent(ctx, ownerId, 'task_created', String(id), {
      task_write_origin: 'internal_upsert',
    })
  }
  return id
}
