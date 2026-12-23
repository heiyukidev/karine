import { startOfLocalDay } from '@karine/datetime'
import { endOfLocalDay } from '@karine/datetime/period-ends'
import {
  listVirtualOccurrenceTimesForWindow,
  resolveTrailingNextSlotMs,
  slotTimelineForWindow,
} from '@karine/recurrence'
import {
  isSlotOpenForCheckIn as isSlotOpenForCheckInFromTypes,
  isSlotWindowStarted,
  isSubDailySlotRecurrence,
  SLOT_OUTCOME,
  slotWindowEndMs,
  type SlotOutcome,
  type SlotOutcomeCandidate,
  hasExceptionOccurrence,
  type RecurrenceConfig,
  type TrackingConfig,
} from '@karine/types/series'
import { assign, concat, filter, find, findLast, first, forEach, get, isEmpty, map, sortBy, uniq, uniqBy } from 'lodash'
import { DateTime } from 'luxon'
import { materializedOccurrence, materializedOccurrenceSlot, fromConvexTask, type ConvexTaskDoc } from './taskDoc'
import { isArchivedHabitSeries, normalizeRecurrence } from './series'

export type Slot = {
  occurrenceDueTime: number
  outcome: SlotOutcome
  materializedTaskId?: string
}

const lookbackWindowEndMs = (nowMs: number, recurrence: RecurrenceConfig): number => {
  if (isSubDailySlotRecurrence(recurrence)) return nowMs + 1
  return slotWindowEndMs(nowMs, recurrence) + 1
}

const resolveNextSlotMs = (
  slotMs: number,
  recurrence: RecurrenceConfig,
  templateDueTime?: number,
): number | undefined => {
  if (typeof templateDueTime !== 'number') return undefined
  return resolveTrailingNextSlotMs({
    lastScheduledMs: slotMs,
    recurrence,
    templateDueTime,
  })
}

export const isSlotOpenForCheckIn = (
  slotMs: number,
  recurrence: RecurrenceConfig,
  nowMs: number,
  templateDueTime?: number,
): boolean =>
  isSlotOpenForCheckInFromTypes(slotMs, recurrence, nowMs, resolveNextSlotMs(slotMs, recurrence, templateDueTime))

export const resolveScheduleAnchorDueTime = (
  headTask: ConvexTaskDoc,
  seriesTasks?: ConvexTaskDoc[],
): number | undefined => {
  const headDueTime = headTask.dueTime
  if (!seriesTasks?.length) {
    return typeof headDueTime === 'number' ? headDueTime : undefined
  }

  const rootTaskId = headTask.recurrence?.rootTaskId ?? headTask._id
  const rootTask = find(seriesTasks, (seriesTask) => seriesTask._id === rootTaskId)
  if (rootTask && typeof rootTask.dueTime === 'number') {
    return rootTask.dueTime
  }

  return typeof headDueTime === 'number' ? headDueTime : undefined
}

export const buildMaterializedOutcomeMap = (
  seriesTasks: ConvexTaskDoc[],
): Map<number, { outcome: SlotOutcome; taskId: string }> => {
  const inferArchivedOutcomes = isArchivedHabitSeries(seriesTasks)
  const bySlot = new Map<number, { outcome: SlotOutcome; taskId: string }>()
  forEach(seriesTasks, (seriesTask) => {
    const occurrence = materializedOccurrence(seriesTask)
    const slot = get(occurrence, 'slot')
    const outcome = get(occurrence, 'outcome')
    if (typeof slot !== 'number' || !outcome) return
    if (get(seriesTask, 'status') !== 'completed' && !inferArchivedOutcomes) return
    bySlot.set(slot, { outcome, taskId: get(seriesTask, '_id') })
  })
  return bySlot
}

const seriesMaterializedRows = (
  materializedBySlot: Map<number, { outcome: SlotOutcome; taskId: string }>,
): Array<{ occurrence: { slot: number; outcome: SlotOutcome }; taskId: string }> =>
  map(Array.from(materializedBySlot.entries()), ([slot, value]) => ({
    occurrence: { slot, outcome: get(value, 'outcome') },
    taskId: get(value, 'taskId'),
  }))

export const isScheduledSlot = (params: {
  headTask: ConvexTaskDoc
  seriesTasks?: ConvexTaskDoc[]
  occurrenceDueTime: number
  nowMs: number
}): boolean => {
  const scheduled = listScheduledSlotTimes({
    headTask: params.headTask,
    seriesTasks: params.seriesTasks,
    windowStart: params.occurrenceDueTime - 86_400_000,
    windowEnd: params.occurrenceDueTime + 86_400_000,
    nowMs: params.nowMs,
  })
  return new Set(scheduled).has(params.occurrenceDueTime)
}

export const assertSlotCompletable = (params: {
  headTask: ConvexTaskDoc
  seriesTasks?: ConvexTaskDoc[]
  occurrenceDueTime: number
  nowMs: number
}): void => {
  const recurrence = normalizeRecurrence(params.headTask.recurrence)
  if (!recurrence?.rrule) throw new Error('Recurrence is not active')
  const { nowMs } = params
  if (
    !isScheduledSlot({
      headTask: params.headTask,
      seriesTasks: params.seriesTasks,
      occurrenceDueTime: params.occurrenceDueTime,
      nowMs,
    })
  ) {
    throw new Error('Occurrence is not a scheduled habit slot')
  }
  if (!isSlotWindowStarted(params.occurrenceDueTime, recurrence, nowMs)) {
    throw new Error('Habit slot completion window has not started')
  }
}

const LOOKBACK_DAYS = 120

const resolveMaxOccurrencesForWindow = (windowStart: number, windowEnd: number): number => {
  const daySpan = Math.ceil((windowEnd - windowStart) / 86_400_000)
  return daySpan + 7
}

export const extraHeadSlotTimes = (params: {
  headTask: ConvexTaskDoc
  recurrence: RecurrenceConfig
  windowStart: number
  windowEnd: number
}): number[] => {
  const headSlot = get(params, 'headTask.dueTime')
  const isOpenHead =
    get(params, 'headTask.status') === 'active' &&
    typeof headSlot === 'number' &&
    headSlot >= get(params, 'windowStart') &&
    headSlot < get(params, 'windowEnd') &&
    !hasExceptionOccurrence(get(params, 'recurrence.exceptionOccurrences') ?? [], headSlot)
  return isOpenHead ? [headSlot] : []
}

export const listScheduledSlotTimes = (params: {
  headTask: ConvexTaskDoc
  seriesTasks?: ConvexTaskDoc[]
  windowStart: number
  windowEnd: number
  nowMs: number
}): number[] => {
  const recurrence = normalizeRecurrence(params.headTask.recurrence)
  const templateDueTime = resolveScheduleAnchorDueTime(params.headTask, params.seriesTasks)
  if (!recurrence?.rrule || typeof templateDueTime !== 'number') return []

  const generated = listVirtualOccurrenceTimesForWindow({
    recurrence,
    templateDueTime,
    windowStart: params.windowStart,
    windowEnd: params.windowEnd,
    nowMs: params.nowMs,
    maxOccurrences: resolveMaxOccurrencesForWindow(params.windowStart, params.windowEnd),
  })

  return sortBy(
    uniq(
      concat(
        extraHeadSlotTimes({
          headTask: params.headTask,
          recurrence,
          windowStart: params.windowStart,
          windowEnd: params.windowEnd,
        }),
        generated,
      ),
    ),
  )
}

const rowsBetween = (rows: ConvexTaskDoc[], status: string, windowStart: number, windowEnd: number) =>
  filter(rows, (row) => row.status === status && (row.dueTime ?? -1) >= windowStart && (row.dueTime ?? -1) < windowEnd)

/** A ring belongs to the latest Slot of its local day at or before it, or to the day's first Slot when it rings ahead of them all. Rows sit at their dueTime, and the rrule only answers for Slots no row has touched. */
export const isDoneForDay = (headTask: ConvexTaskDoc, seriesTasks: ConvexTaskDoc[], atMs: number): boolean => {
  const recurrence = normalizeRecurrence(headTask.recurrence)
  if (!recurrence?.rrule) return false
  const dayStart = startOfLocalDay(atMs, recurrence.timezone)
  const doneRows = sortBy(
    rowsBetween(seriesTasks, 'completed', dayStart, endOfLocalDay(atMs, recurrence.timezone) + 1),
    'dueTime',
  )
  const doneBeforeRing = findLast(doneRows, (row) => (row.dueTime ?? -1) <= atMs)
  const subDaily = isSubDailySlotRecurrence(recurrence)
  if (!doneBeforeRing && subDaily) return false
  const heldBy = doneBeforeRing ?? first(doneRows)
  const heldAt = heldBy?.dueTime
  if (!heldBy || heldAt === undefined) return false
  const gapStart = doneBeforeRing ? heldAt : dayStart
  const gapEnd = doneBeforeRing ? atMs + 1 : heldAt + 1
  if (!isEmpty(rowsBetween(seriesTasks, 'active', gapStart, gapEnd))) return false
  const doneSlot = materializedOccurrenceSlot(heldBy)
  const sitsOnOwnSlot = doneSlot === heldAt
  const windowStart = doneBeforeRing && sitsOnOwnSlot ? gapStart + 1 : gapStart
  const windowEnd = !doneBeforeRing && sitsOnOwnSlot ? gapEnd - 1 : gapEnd
  const canAnchorOnDoneSlot = typeof doneSlot === 'number' && doneSlot < windowStart
  if (subDaily && !canAnchorOnDoneSlot) return false
  const templateDueTime = subDaily ? doneSlot : resolveScheduleAnchorDueTime(headTask, seriesTasks)
  if (typeof templateDueTime !== 'number') return false
  return isEmpty(
    listVirtualOccurrenceTimesForWindow({
      recurrence,
      templateDueTime,
      windowStart,
      windowEnd,
      nowMs: atMs,
      maxOccurrences: 1,
    }),
  )
}

const attachMaterializedTaskId = (
  slot: SlotOutcomeCandidate,
  materializedBySlot: Map<number, { outcome: SlotOutcome; taskId: string }>,
): Slot => {
  const materialized = materializedBySlot.get(get(slot, 'slot'))
  return {
    occurrenceDueTime: get(slot, 'slot'),
    outcome: get(slot, 'outcome', SLOT_OUTCOME.pending),
    ...(materialized ? { materializedTaskId: get(materialized, 'taskId') } : {}),
  }
}

type EnumeratedTimeline = {
  slots: Slot[]
  currentOpenSlot: Slot | null
  overviewSlots: Slot[]
}

const enumerateSlotTimeline = (params: {
  headTask: ConvexTaskDoc
  seriesTasks: ConvexTaskDoc[]
  habit: TrackingConfig
  windowStart: number
  windowEnd: number
  nowMs: number
}): EnumeratedTimeline => {
  const recurrence = normalizeRecurrence(params.headTask.recurrence)
  const templateDueTime = resolveScheduleAnchorDueTime(params.headTask, params.seriesTasks)
  if (!recurrence?.rrule || typeof templateDueTime !== 'number') {
    return { slots: [], currentOpenSlot: null, overviewSlots: [] }
  }

  const head = assign({}, fromConvexTask(params.headTask), {
    tracking: params.habit,
  })
  const materializedBySlot = buildMaterializedOutcomeMap(params.seriesTasks)
  const materializedRows = seriesMaterializedRows(materializedBySlot)
  const timeline = slotTimelineForWindow({
    recurrence,
    templateDueTime,
    windowStart: params.windowStart,
    windowEnd: params.windowEnd,
    nowMs: params.nowMs,
    head,
    extraSlotTimes: extraHeadSlotTimes({
      headTask: params.headTask,
      recurrence,
      windowStart: params.windowStart,
      windowEnd: params.windowEnd,
    }),
    maxOccurrences: resolveMaxOccurrencesForWindow(params.windowStart, params.windowEnd),
    materialized: map(materializedRows, (row) => get(row, 'occurrence')),
  })
  const classifiedSlots = get(timeline, 'slots')
  const currentOpenSlot = get(timeline, 'currentOpenSlot')
  const overviewSlots = get(timeline, 'overviewSlots')

  return {
    slots: map(classifiedSlots, (slot) => attachMaterializedTaskId(slot, materializedBySlot)),
    currentOpenSlot: currentOpenSlot ? attachMaterializedTaskId(currentOpenSlot, materializedBySlot) : null,
    overviewSlots: map(overviewSlots, (slot) => attachMaterializedTaskId(slot, materializedBySlot)),
  }
}

export const enumerateSlots = (params: {
  headTask: ConvexTaskDoc
  seriesTasks: ConvexTaskDoc[]
  habit: TrackingConfig
  windowStart: number
  windowEnd: number
  nowMs: number
}): Slot[] => get(enumerateSlotTimeline(params), 'slots')

export const buildLookbackSlots = (params: {
  headTask: ConvexTaskDoc
  seriesTasks: ConvexTaskDoc[]
  habit: TrackingConfig
  nowMs: number
}): (EnumeratedTimeline & { recurrence: RecurrenceConfig }) | null => {
  const recurrence = normalizeRecurrence(params.headTask.recurrence)
  const templateDueTime = resolveScheduleAnchorDueTime(params.headTask, params.seriesTasks)
  if (!recurrence?.rrule || typeof templateDueTime !== 'number') return null
  const windowEnd = Math.max(params.nowMs + 1, lookbackWindowEndMs(params.nowMs, recurrence))
  const windowStart = DateTime.fromMillis(params.nowMs, { zone: recurrence.timezone })
    .minus({ days: LOOKBACK_DAYS })
    .startOf('day')
    .toMillis()

  return {
    recurrence,
    ...enumerateSlotTimeline({
      headTask: params.headTask,
      seriesTasks: params.seriesTasks,
      habit: params.habit,
      windowStart,
      windowEnd,
      nowMs: params.nowMs,
    }),
  }
}

export const resolveCurrentOpenSlot = (params: {
  headTask: ConvexTaskDoc
  seriesTasks: ConvexTaskDoc[]
  habit: TrackingConfig
  nowMs: number
}): Slot | null => {
  const lookback = buildLookbackSlots(params)
  if (!lookback) return null
  return get(lookback, 'currentOpenSlot')
}

export const buildMaterializedHistoryMonthSlots = (params: {
  seriesTasks: ConvexTaskDoc[]
  monthStart: number
  monthEnd: number
}): Slot[] => {
  const materialized = buildMaterializedOutcomeMap(params.seriesTasks)
  return filter(
    map(Array.from(materialized.entries()), ([occurrenceDueTime, value]) => ({
      occurrenceDueTime,
      outcome: value.outcome,
      materializedTaskId: value.taskId,
    })),
    (slot) => slot.occurrenceDueTime >= params.monthStart && slot.occurrenceDueTime < params.monthEnd,
  )
}

export const buildCalendarMonthSlots = (params: {
  headTask: ConvexTaskDoc
  seriesTasks: ConvexTaskDoc[]
  habit: TrackingConfig
  monthStart: number
  monthEnd: number
  nowMs: number
}): Slot[] =>
  uniqBy(
    enumerateSlots({
      headTask: params.headTask,
      seriesTasks: params.seriesTasks,
      habit: params.habit,
      windowStart: params.monthStart,
      windowEnd: params.monthEnd,
      nowMs: params.nowMs,
    }),
    (slot) => slot.occurrenceDueTime,
  )
