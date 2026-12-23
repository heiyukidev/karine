import { every, filter, get, some } from 'lodash'
import type { SeriesState } from '@karine/types/series'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { materializedOccurrence, type ConvexTaskDoc } from './taskDoc'
import { scheduleTaskDomainEvent } from './productAnalytics'
import { isSeriesMemberEligibleForActiveOrEnded, loadSeries, normalizeRecurrence } from './series'
import { assertOwnerCanWriteTask } from './taskShareAuthz'
import { stampListActivity } from './listActivity'
import { getDocById } from './getDocById'

export type UnarchiveScope = 'series' | 'single'

export const resolveUnarchiveScope = (
  task: ConvexTaskDoc,
  seriesTasks: ConvexTaskDoc[],
  rootTask?: ConvexTaskDoc | null,
): UnarchiveScope => {
  const recurrence = normalizeRecurrence(task.recurrence)
  if (!recurrence?.rrule) {
    return 'single'
  }

  const rootTaskId = task.recurrence?.rootTaskId ?? task._id
  const inSeries = filter(
    seriesTasks,
    (seriesTask) => seriesTask._id === rootTaskId || seriesTask.recurrence?.rootTaskId === rootTaskId,
  )
  if (!some(inSeries, (seriesTask) => seriesTask._id === task._id)) {
    inSeries.push(task)
  }
  const resolvedRoot = rootTask ?? (task._id === rootTaskId ? task : null)
  if (resolvedRoot && !some(inSeries, (seriesTask) => seriesTask._id === rootTaskId)) {
    inSeries.push(resolvedRoot)
  }
  const nonDeletedInSeries = filter(inSeries, (seriesTask) => seriesTask.status !== 'deleted')
  const seriesStateCache = new Map<string, SeriesState>()
  const scopeMembers = filter(
    nonDeletedInSeries,
    (seriesTask) =>
      seriesTask.status === 'archived' ||
      isSeriesMemberEligibleForActiveOrEnded(seriesTask, inSeries, seriesStateCache),
  )
  const hasArchivedMember = some(scopeMembers, (seriesTask) => seriesTask.status === 'archived')
  const allScopeMembersArchived = every(scopeMembers, (seriesTask) => seriesTask.status === 'archived')
  return hasArchivedMember && allScopeMembersArchived ? 'series' : 'single'
}

export const resolveStatusOnUnarchive = (task: ConvexTaskDoc): string =>
  get(task, 'status') === 'archived' && get(materializedOccurrence(task), 'outcome') === 'completed'
    ? 'completed'
    : 'active'

const withUpdatedAt = <T extends Record<string, unknown>>(fields: T) => ({
  ...fields,
  updatedAt: Date.now(),
})

const findById = async (ctx: QueryCtx | MutationCtx, taskId: string) => {
  try {
    return await getDocById(ctx, 'tasks', taskId)
  } catch {
    return null
  }
}

export type UnarchiveForUserArgs = {
  taskId: string
}

const unarchiveArchivedSeriesMembers = async (
  ctx: MutationCtx,
  seriesTasks: ConvexTaskDoc[],
  rootTaskId: string,
  task: ConvexTaskDoc,
) => {
  for (const seriesTask of seriesTasks) {
    if (seriesTask.status === 'archived') {
      await ctx.db.patch(seriesTask._id as Id<'tasks'>, withUpdatedAt({ status: resolveStatusOnUnarchive(seriesTask) }))
    }
  }
  if (!some(seriesTasks, (st) => st._id === rootTaskId)) {
    const rootDoc = await getDocById(ctx, 'tasks', rootTaskId)
    if (rootDoc?.status === 'archived') {
      await ctx.db.patch(rootTaskId as Id<'tasks'>, withUpdatedAt({ status: resolveStatusOnUnarchive(rootDoc) }))
    }
  }
  if (task._id !== rootTaskId && !some(seriesTasks, (st) => st._id === task._id)) {
    const strayDoc = await getDocById(ctx, 'tasks', task._id)
    if (strayDoc?.status === 'archived') {
      await ctx.db.patch(task._id as Id<'tasks'>, withUpdatedAt({ status: resolveStatusOnUnarchive(strayDoc) }))
    }
  }
}

export const unarchiveForUserInner = async (ctx: MutationCtx, user: Doc<'users'>, args: UnarchiveForUserArgs) => {
  const task = await findById(ctx, args.taskId)
  if (!task) throw new Error('Task not found')

  await assertOwnerCanWriteTask(ctx, user, task)

  if (task.googleEvent?.eventId) {
    throw new Error('Cannot unarchive Google Calendar synced tasks')
  }

  const series = await loadSeries(ctx, args.taskId, task)
  if (!series) throw new Error('Task not found')
  const { rootTaskId, members: seriesTasks } = series

  if (task.status !== 'archived') {
    return task
  }

  const rootDoc = rootTaskId === task._id ? task : await getDocById(ctx, 'tasks', rootTaskId)
  const scope = resolveUnarchiveScope(task, seriesTasks, rootDoc)

  if (scope === 'series') {
    await unarchiveArchivedSeriesMembers(ctx, seriesTasks, rootTaskId, task)
    await scheduleTaskDomainEvent(ctx, user._id, 'task_unarchived', String(task._id), { scope: 'full' })
  } else {
    await ctx.db.patch(task._id, withUpdatedAt({ status: resolveStatusOnUnarchive(task) }))
    await scheduleTaskDomainEvent(ctx, user._id, 'task_unarchived', String(task._id), { scope: 'occurrence' })
  }
  await stampListActivity(ctx, [(task as ConvexTaskDoc).teamId])

  return await ctx.db.get(task._id)
}

/**
 * Read-side scope for the edit page. Returns `null` instead of throwing when the
 * Task is missing or the user cannot write it: clients open Device-copy Tasks
 * (pending Create ids, rows deleted elsewhere, shared rows) and a thrown query
 * surfaces as a render error on the subscriber. Same contract as
 * `getForCurrentUser`.
 */
export const getUnarchiveScopeForTask = async (ctx: QueryCtx | MutationCtx, user: Doc<'users'>, taskId: string) => {
  const task = await findById(ctx, taskId)
  if (!task) return null
  try {
    await assertOwnerCanWriteTask(ctx, user, task)
  } catch (error) {
    if (error instanceof Error && error.message === 'Access denied') return null
    throw error
  }

  const series = await loadSeries(ctx, taskId, task)
  if (!series) return null
  const { rootTaskId, members: seriesTasks } = series
  const rootDoc = rootTaskId === task._id ? task : await getDocById(ctx, 'tasks', rootTaskId)
  return { scope: resolveUnarchiveScope(task, seriesTasks, rootDoc) }
}
