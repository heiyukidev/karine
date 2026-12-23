import { listVirtualOccurrenceTimesForWindow, toVirtual as toVirtualCore } from '@karine/recurrence'
import type { Task } from '@karine/types'
import { SERIES_KIND, hasTracking, seriesState, type TrackingConfig } from '@karine/types/series'
import { compact, filter, flatMap, get, groupBy, map, omit, sortBy, uniq } from 'lodash'
import { fromConvexTask, trackingFromPersistence, type ConvexTaskDoc } from './taskDoc'
import { extraHeadSlotTimes, resolveCurrentOpenSlot } from './slotTimeline'
import { normalizeRecurrence, pickRecurringSeriesHeadTasks, resolveTrackingForSeries, toConvexTracking } from './series'

const virtualIdFromDomainTask = (virtualTask: Task): string => virtualTask.id

export const materializeVirtualOccurrence = (doc: ConvexTaskDoc, occurrenceDueTime: number): ConvexTaskDoc => {
  const virtualTask = toVirtualCore(fromConvexTask(doc), occurrenceDueTime)
  return {
    ...omit(doc, ['_creationTime']),
    _id: virtualIdFromDomainTask(virtualTask),
    dueTime: virtualTask.dueTime,
    endTime: virtualTask.endTime,
    status: virtualTask.status,
    completedAt: virtualTask.completedAt,
    originalOccurrenceDueTime: virtualTask.originalOccurrenceDueTime,
    recurrence: virtualTask.recurrence,
  }
}

export const buildPersistedRecurrenceOccurrenceKeys = (allTasks: ConvexTaskDoc[]): Set<string> =>
  new Set(
    compact(
      flatMap(allTasks, (t) => {
        const rootId = t.recurrence?.rootTaskId
        if (!rootId || rootId === t._id || typeof t.dueTime !== 'number') return []
        if (typeof t.originalOccurrenceDueTime === 'number') {
          return [`${rootId}:${t.originalOccurrenceDueTime}`]
        }
        return [`${rootId}:${t.dueTime}`]
      }),
    ),
  )

const collectKarineOwnedRecurrenceRootIds = (seriesHeads: ConvexTaskDoc[]): Set<string> =>
  new Set(map(seriesHeads, (head) => String(head.recurrence?.rootTaskId ?? head._id)))

export const filterPersistedExcludingKarineRecurrenceRoots = (
  persisted: ConvexTaskDoc[],
  karineRootIds: Set<string>,
  karineRootsWithReplacementCards: Set<string> = new Set(),
): ConvexTaskDoc[] =>
  filter(persisted, (task) => {
    if (!task.recurrence?.rrule) return true
    const root = String(task.recurrence?.rootTaskId ?? task._id)
    if (!karineRootIds.has(root)) return true
    if (typeof task.dueTime === 'number') return false
    if (!karineRootsWithReplacementCards.has(root)) return true
    return false
  })

const filterKarinePersistedFromCatchUpBacklog = (
  persisted: ConvexTaskDoc[],
  karineRootIds: Set<string>,
): ConvexTaskDoc[] =>
  filter(persisted, (task) => {
    if (!task.recurrence?.rrule) return true
    const root = String(task.recurrence?.rootTaskId ?? task._id)
    return !karineRootIds.has(root)
  })

const resolveEffectiveHabitForSeries = (
  headTask: ConvexTaskDoc,
  seriesTasks: ConvexTaskDoc[],
  nowMs: number,
): TrackingConfig => {
  const tracking = resolveTrackingForSeries(headTask, seriesTasks)
  if (tracking && hasTracking(trackingFromPersistence(tracking))) return tracking
  return toConvexTracking({ trackingIntervals: [{ startAt: nowMs }] })
}

export const buildKarineOwnedPlanningSlotCards = (params: {
  seriesHeads: ConvexTaskDoc[]
  seriesTasksByRoot: Map<string, ConvexTaskDoc[]>
  windowStart: number
  windowEnd: number
  nowMs: number
}): ConvexTaskDoc[] =>
  flatMap(params.seriesHeads, (headTask) => {
    if (get(seriesState(fromConvexTask(headTask)), 'kind') !== SERIES_KIND.karineActive) return []
    const rootTaskId = headTask.recurrence?.rootTaskId ?? headTask._id
    const seriesTasks = params.seriesTasksByRoot.get(String(rootTaskId)) ?? [headTask]
    const habit = resolveEffectiveHabitForSeries(headTask, seriesTasks, params.nowMs)
    const recurrence = normalizeRecurrence(headTask.recurrence)
    if (!recurrence?.rrule || typeof headTask.dueTime !== 'number') return []

    const currentSlot = resolveCurrentOpenSlot({
      headTask,
      seriesTasks,
      habit,
      nowMs: params.nowMs,
    })

    const minForwardTime = currentSlot ? currentSlot.occurrenceDueTime + 1 : params.windowStart
    // The generator skips the head's own due time; a future head has no current slot to stand in for it.
    const forwardTimes = filter(
      sortBy(
        uniq([
          ...extraHeadSlotTimes({
            headTask,
            recurrence,
            windowStart: params.windowStart,
            windowEnd: params.windowEnd,
          }),
          ...listVirtualOccurrenceTimesForWindow({
            recurrence,
            templateDueTime: headTask.dueTime,
            windowStart: params.windowStart,
            windowEnd: params.windowEnd,
            nowMs: params.nowMs,
          }),
        ]),
      ),
      (occurrenceDueTime) => occurrenceDueTime >= minForwardTime,
    )

    const occurrenceTimes = uniq(
      compact([
        currentSlot && currentSlot.occurrenceDueTime < params.windowEnd ? currentSlot.occurrenceDueTime : null,
        ...forwardTimes,
      ]),
    )

    return map(occurrenceTimes, (occurrenceDueTime) => materializeVirtualOccurrence(headTask, occurrenceDueTime))
  })

export const expandPlanningListWithVirtuals = (opts: {
  allTasks: ConvexTaskDoc[]
  persisted: ConvexTaskDoc[]
  windowStart: number
  windowEnd: number
  baseFilter?: (task: ConvexTaskDoc) => boolean
  nowMs: number
}): ConvexTaskDoc[] => {
  const { nowMs } = opts
  const eligibleTasks = filter(opts.allTasks, (task) => !opts.baseFilter || opts.baseFilter(task))
  const karineHeads = filter(
    pickRecurringSeriesHeadTasks(eligibleTasks),
    (task) => get(seriesState(fromConvexTask(task)), 'kind') === SERIES_KIND.karineActive,
  )
  const karineRootIds = collectKarineOwnedRecurrenceRootIds(karineHeads)

  const seriesTasksByRoot = groupBy(
    filter(opts.allTasks, (task) => {
      const root = task.recurrence?.rootTaskId
      if (root) return karineRootIds.has(String(root))
      return karineRootIds.has(String(task._id))
    }),
    (task) => String(task.recurrence?.rootTaskId ?? task._id),
  )

  const karineCards = buildKarineOwnedPlanningSlotCards({
    seriesHeads: karineHeads,
    seriesTasksByRoot: new Map(map(seriesTasksByRoot, (tasks, rootId) => [rootId, tasks] as const)),
    windowStart: opts.windowStart,
    windowEnd: opts.windowEnd,
    nowMs,
  })
  const karineRootsWithReplacementCards = new Set(
    map(karineCards, (card) => String(card.recurrence?.rootTaskId ?? card._id)),
  )

  const filteredPersisted = filterPersistedExcludingKarineRecurrenceRoots(
    opts.persisted,
    karineRootIds,
    karineRootsWithReplacementCards,
  )

  const persistedOccKeys = buildPersistedRecurrenceOccurrenceKeys(filteredPersisted)
  const dedupedKarineCards = filter(
    karineCards,
    (card) => !persistedOccKeys.has(`${card.recurrence?.rootTaskId}:${card.dueTime}`),
  )

  return [...filteredPersisted, ...dedupedKarineCards]
}

export const buildKarineOwnedCatchUpSlotCards = (params: {
  seriesHeads: ConvexTaskDoc[]
  seriesTasksByRoot: Map<string, ConvexTaskDoc[]>
  startOfToday: number
  startOfTomorrow: number
  nowMs: number
}): ConvexTaskDoc[] =>
  compact(
    map(params.seriesHeads, (headTask) => {
      if (get(seriesState(fromConvexTask(headTask)), 'kind') !== SERIES_KIND.karineActive) return null
      const rootTaskId = headTask.recurrence?.rootTaskId ?? headTask._id
      const seriesTasks = params.seriesTasksByRoot.get(String(rootTaskId)) ?? [headTask]
      const habit = resolveEffectiveHabitForSeries(headTask, seriesTasks, params.nowMs)

      const currentSlot = resolveCurrentOpenSlot({
        headTask,
        seriesTasks,
        habit,
        nowMs: params.nowMs,
      })
      if (!currentSlot) return null
      if (currentSlot.occurrenceDueTime >= params.startOfTomorrow) return null

      return materializeVirtualOccurrence(headTask, currentSlot.occurrenceDueTime)
    }),
  )

/**
 * Catch Up-facing expansion entry point: picks the Karine-active Series heads
 * from the eligible recurring templates, builds their current-slot cards, and
 * hands back the matching persisted-row exclusion so Catch Up never re-learns
 * Karine-root collection.
 */
export const expandCatchUpBacklogWithKarineSlots = (params: {
  recurringTemplates: ConvexTaskDoc[]
  allTasks: ConvexTaskDoc[]
  startOfToday: number
  startOfTomorrow: number
  nowMs: number
}): {
  karineCards: ConvexTaskDoc[]
  excludeKarinePersisted: (persisted: ConvexTaskDoc[]) => ConvexTaskDoc[]
} => {
  const karineHeads = filter(
    pickRecurringSeriesHeadTasks(params.recurringTemplates),
    (task) => get(seriesState(fromConvexTask(task)), 'kind') === SERIES_KIND.karineActive,
  )
  const seriesTasksByRoot = groupBy(
    filter(params.allTasks, (task) => Boolean(task.recurrence?.rootTaskId)),
    (task) => String(task.recurrence?.rootTaskId),
  )

  const karineCards = buildKarineOwnedCatchUpSlotCards({
    seriesHeads: karineHeads,
    seriesTasksByRoot: new Map(map(seriesTasksByRoot, (tasks, rootId) => [rootId, tasks] as const)),
    startOfToday: params.startOfToday,
    startOfTomorrow: params.startOfTomorrow,
    nowMs: params.nowMs,
  })

  const karineRootIds = collectKarineOwnedRecurrenceRootIds(karineHeads)
  return {
    karineCards,
    excludeKarinePersisted: (persisted) => filterKarinePersistedFromCatchUpBacklog(persisted, karineRootIds),
  }
}
