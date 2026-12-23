import type { Task } from '@karine/types'
import {
  SERIES_KIND,
  attachTracking,
  hasTracking,
  normalizeTrackingIntervals,
  seriesState,
  type SeriesState,
  type TrackingConfig,
  type TrackingInterval,
} from '@karine/types/series'
import { assign, filter, forEach, get, keyBy, maxBy, some } from 'lodash'
import { normalizeRecurrence } from './recurrence'
import {
  fromConvexTask,
  materializedOccurrence,
  trackingFromConvexHabit,
  trackingFromDoc,
  trackingFromPersistence,
  trackingPersistenceFromDoc,
  type ConvexTaskDoc,
} from './taskDoc'
import { getSeriesTasks } from './seriesTasks'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { getDocById } from './getDocById'

/** Persistence adapter: write Tracking Config. */
export const toConvexTracking = (tracking?: TrackingConfig | null): TrackingConfig => {
  const config = trackingFromPersistence(tracking) ?? { trackingIntervals: [] }
  return { trackingIntervals: normalizeTrackingIntervals(config) }
}

export const trackingFromIntervals = (intervals: TrackingInterval[]): TrackingConfig =>
  toConvexTracking({ trackingIntervals: intervals })

export const resolveTrackingForAttach = (params: {
  existingHabit?: TrackingConfig | null
  head: Pick<Task, 'recurrence' | 'externalSource'>
}): TrackingConfig => {
  if (get(seriesState(params.head), 'recurrenceOn') && params.existingHabit) {
    return params.existingHabit
  }
  return toConvexTracking(
    attachTracking(
      trackingFromPersistence(params.existingHabit),
      Date.now(),
      get(seriesState(params.head), 'recurrenceOn'),
    ),
  )
}

const cachedSeriesState = (task: ConvexTaskDoc, cache: Map<string, SeriesState>, nowMs?: number): SeriesState => {
  const id = get(task, '_id')
  const hit = cache.get(id)
  if (hit) return hit
  const state = seriesState(fromConvexTask(task), nowMs)
  cache.set(id, state)
  return state
}

const seriesStateForTracking = (
  headTask: ConvexTaskDoc,
  tracking?: TrackingConfig | null,
  nowMs?: number,
): SeriesState =>
  seriesState(assign({}, fromConvexTask(headTask), { tracking: trackingFromPersistence(tracking) }), nowMs)

export const isActiveSeriesHead = (seriesTask: ConvexTaskDoc, cache?: Map<string, SeriesState>): boolean => {
  const state = cache ? cachedSeriesState(seriesTask, cache) : seriesState(fromConvexTask(seriesTask))
  return seriesTask.status === 'active' && get(state, 'recurrenceOn')
}

const collectSeriesTasks = <T extends ConvexTaskDoc>(task: T, seriesTasks: T[]): T[] => {
  const rootId = task.recurrence?.rootTaskId ?? task._id
  const inSeries = filter(
    seriesTasks,
    (seriesTask) => seriesTask._id === rootId || seriesTask.recurrence?.rootTaskId === rootId,
  )
  if (!some(inSeries, (seriesTask) => seriesTask._id === task._id)) {
    inSeries.push(task)
  }
  return inSeries
}

/** A row's persisted Tracking as a Tracking Config, reading a leftover nest `habit` as its intervals. */
export const persistedTrackingConfig = (doc?: ConvexTaskDoc): TrackingConfig | null => {
  const persisted = trackingPersistenceFromDoc(doc)
  return persisted ? toConvexTracking(trackingFromConvexHabit(persisted)) : null
}

export const resolveTrackingForSeries = (
  headTask: ConvexTaskDoc,
  seriesTasks: ConvexTaskDoc[],
): TrackingConfig | null => {
  const persisted = persistedTrackingConfig(headTask)
  if (persisted) return persisted

  const tasksById = keyBy(seriesTasks, '_id')
  let ancestorId = headTask.recurrence?.previousTaskId
  while (ancestorId) {
    const ancestor = tasksById[ancestorId]
    const ancestorPersisted = persistedTrackingConfig(ancestor)
    if (ancestorPersisted) return ancestorPersisted
    ancestorId = ancestor?.recurrence?.previousTaskId
  }

  const rootId = headTask.recurrence?.rootTaskId
  if (rootId && rootId !== headTask._id) {
    const root = tasksById[rootId]
    const rootPersisted = persistedTrackingConfig(root)
    if (rootPersisted) return rootPersisted
  }

  return null
}

export const pickRecurringSeriesHeadTasks = <T extends ConvexTaskDoc>(templates: T[]): T[] => {
  const seriesHeads = new Map<string, T>()
  forEach(templates, (t) => {
    const rootId = t.recurrence?.rootTaskId ?? t._id
    const isRoot = !t.recurrence?.rootTaskId || t.recurrence.rootTaskId === t._id
    const existing = seriesHeads.get(rootId)
    if (!existing || isRoot) {
      seriesHeads.set(rootId, t)
      return
    }
    if (existing.recurrence?.rootTaskId === existing._id) return
    if ((t.dueTime || 0) > (existing.dueTime || 0)) {
      seriesHeads.set(rootId, t)
    }
  })
  return Array.from(seriesHeads.values())
}

const resolveSeriesHead = <T extends ConvexTaskDoc>(task: T, seriesTasks: T[]): T => {
  const inSeries = collectSeriesTasks(task, seriesTasks)
  const cache = new Map<string, SeriesState>()

  const activeHeads = filter(inSeries, (seriesTask) => isActiveSeriesHead(seriesTask, cache))
  if (activeHeads.length > 0) {
    return maxBy(activeHeads, (seriesTask) => seriesTask.dueTime ?? 0) ?? activeHeads[0]
  }

  const withTracking = filter(inSeries, (seriesTask) => hasTracking(trackingFromDoc(seriesTask)))
  const trackingTask = withTracking[0]
  if (trackingTask) return trackingTask

  const heads = pickRecurringSeriesHeadTasks(inSeries)
  return heads[0] ?? task
}

export const resolveLiveHead = <T extends ConvexTaskDoc>(members: T[]): T => {
  const seed = members[0]
  if (!seed) throw new Error('Series members required')
  return resolveSeriesHead(seed, members)
}

export const resolveSeriesContext = <T extends ConvexTaskDoc>(task: T, seriesTasks: T[]) => {
  const rootTaskId = task.recurrence?.rootTaskId ?? task._id
  const headTask = resolveSeriesHead(task, seriesTasks)
  const tracking = resolveTrackingForSeries(headTask, seriesTasks)
  return { rootTaskId, headTask, tracking }
}

export type SeriesContext = {
  loadedTask: Doc<'tasks'>
  rootTaskId: string
  headTask: Doc<'tasks'>
  members: Doc<'tasks'>[]
  tracking: TrackingConfig | null
  writeTask: Doc<'tasks'>
}

export const loadSeries = async (
  ctx: QueryCtx | MutationCtx,
  taskId: string,
  loadedTask?: Doc<'tasks'> | null,
): Promise<SeriesContext | null> => {
  const task = loadedTask ?? (await getDocById(ctx, 'tasks', taskId))
  if (!task) return null

  const normalizedRecurrence = normalizeRecurrence(task.recurrence)
  if (!get(normalizedRecurrence, 'rrule')) {
    const members = [task]
    const tracking = resolveTrackingForSeries(task, members)
    return {
      loadedTask: task,
      rootTaskId: String(task._id),
      headTask: task,
      members,
      tracking,
      writeTask: task,
    }
  }

  const rootTaskId = String(get(normalizedRecurrence, 'rootTaskId') ?? task._id)
  const members = await getSeriesTasks(ctx, rootTaskId)
  const { headTask, tracking } = resolveSeriesContext(task, members)
  return {
    loadedTask: task,
    rootTaskId,
    headTask,
    members,
    tracking,
    writeTask: headTask,
  }
}

export const isTrackingEnabledForSeries = (task: ConvexTaskDoc, seriesTasks: ConvexTaskDoc[]): boolean => {
  const { headTask, tracking } = resolveSeriesContext(task, seriesTasks)
  return get(seriesStateForTracking(headTask, tracking, Date.now()), 'countsMissedOccurrences')
}

const isActiveHabitMember = (task: ConvexTaskDoc, cache: Map<string, SeriesState>): boolean => {
  if (!hasTracking(trackingFromDoc(task))) return false
  if (task.status === 'archived' || task.status === 'deleted') return false
  return get(cachedSeriesState(task, cache), 'kind') === SERIES_KIND.karineActive
}

export const isSeriesMemberEligibleForActiveOrEnded = (
  task: ConvexTaskDoc,
  seriesTasks: ConvexTaskDoc[],
  cache: Map<string, SeriesState>,
): boolean => {
  if (isActiveHabitMember(task, cache)) {
    const isCompletedMaterialized =
      task.status === 'completed' && typeof get(materializedOccurrence(task), 'slot') === 'number'
    if (!isCompletedMaterialized) return true
  }
  if (isActiveSeriesHead(task, cache)) return true
  if (!hasTracking(trackingFromDoc(task))) return false
  if (get(cachedSeriesState(task, cache), 'recurrenceOn')) return false
  if (task.status !== 'active') return false
  if (some(seriesTasks, (seriesTask) => isActiveHabitMember(seriesTask, cache))) return false
  return true
}

export const isArchivedHabitSeries = (seriesTasks: ConvexTaskDoc[]): boolean => {
  if (seriesTasks.length === 0) return false
  const headTask = resolveLiveHead(seriesTasks)
  if (!resolveTrackingForSeries(headTask, seriesTasks)) return false
  const cache = new Map<string, SeriesState>()
  return !some(seriesTasks, (seriesTask) => isSeriesMemberEligibleForActiveOrEnded(seriesTask, seriesTasks, cache))
}

export const isArchivedHabitTask = (task: ConvexTaskDoc, seriesTasks: ConvexTaskDoc[]): boolean =>
  isArchivedHabitSeries(seriesTasks.length > 0 ? seriesTasks : [task])
