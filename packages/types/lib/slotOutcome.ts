import { startOfLocalDay } from '@karine/datetime'
import {
  endOfLocalDay,
  endOfLocalMonth,
  endOfLocalQuarter,
  endOfLocalWeek,
  endOfLocalYear,
} from '@karine/datetime/period-ends'
import { compact, concat, filter, forEach, get, includes, map, maxBy, reduce, sortBy, takeRight, uniq } from 'lodash'
import { parseClosed, TaskStatus } from './closedVocabulary'
import { seriesState, type RecurrenceConfig } from './recurrence'
import { parseRruleFrequency, type RruleFreq } from './rruleFrequency'
import { SERIES_SLOT_MS_MODE, seriesSlotMs, type SeriesSlotMsTask } from './seriesSlotMs'
import type { Task } from './task'
import { isSlotInTrackingIntervals, normalizeTrackingIntervals, type TrackingInterval } from './tracking'

export const SLOT_OUTCOME = {
  pending: 'pending',
  completed: 'completed',
  missed: 'missed',
} as const

export type SlotOutcome = (typeof SLOT_OUTCOME)[keyof typeof SLOT_OUTCOME]

export type SlotOutcomeCandidate = {
  slot: number
  outcome?: SlotOutcome
}

type MaterializedOccurrenceTask = SeriesSlotMsTask

function materializedSlotOutcome(task: Pick<Task, 'status' | 'completedAt'>): SlotOutcome | undefined {
  const status = get(task, 'status')
  if (status === TaskStatus.completed) {
    return SLOT_OUTCOME.completed
  }
  if (status === TaskStatus.archived && typeof get(task, 'completedAt') === 'number') {
    return SLOT_OUTCOME.completed
  }
  return undefined
}

export function materializedOccurrence(task: MaterializedOccurrenceTask): SlotOutcomeCandidate | undefined {
  const slot = seriesSlotMs(task, SERIES_SLOT_MS_MODE.materialized)
  if (typeof slot !== 'number') return undefined
  const id = get(task, 'id')
  const rootId = get(task, ['recurrence', 'rootTaskId']) ?? id
  if (id === rootId) {
    return { slot, outcome: SLOT_OUTCOME.completed }
  }
  const outcome = materializedSlotOutcome(task)
  if (outcome === undefined) return { slot }
  return { slot, outcome }
}

export function materializedOccurrenceSlot(task: MaterializedOccurrenceTask): number | undefined {
  return seriesSlotMs(task, SERIES_SLOT_MS_MODE.materialized)
}

type SlotWindow = { freq: RruleFreq; interval: number; timezone: string }

const FALLBACK_SLOT_WINDOW_FREQ: RruleFreq = 'daily'
const FALLBACK_SLOT_WINDOW_INTERVAL = 1

function slotWindowFromRecurrence(recurrence: Pick<RecurrenceConfig, 'rrule' | 'timezone'> | undefined): SlotWindow {
  const timezone = get(recurrence, 'timezone') || 'UTC'
  const parsed = parseRruleFrequency(get(recurrence, 'rrule') ?? '')
  if (!parsed) {
    return { freq: FALLBACK_SLOT_WINDOW_FREQ, interval: FALLBACK_SLOT_WINDOW_INTERVAL, timezone }
  }
  return { freq: get(parsed, 'freq'), interval: get(parsed, 'interval'), timezone }
}

export const HABITS_OVERVIEW_SLOT_COUNT = 14

const SUB_DAILY_FREQS: RruleFreq[] = ['hourly', 'minutely', 'secondly']

const isSubDailySlotWindow = (slotWindow: SlotWindow): boolean => includes(SUB_DAILY_FREQS, get(slotWindow, 'freq'))

export function isSubDailySlotRecurrence(
  recurrence: Pick<RecurrenceConfig, 'rrule' | 'timezone'> | undefined,
): boolean {
  return isSubDailySlotWindow(slotWindowFromRecurrence(recurrence))
}

const slotTimezone = (slotWindow: SlotWindow): string => get(slotWindow, 'timezone') || 'UTC'

function nextSlotBySlotFromSortedUnique(sortedUniqueTimes: number[]): Map<number, number> {
  const nextBySlot = new Map<number, number>()
  forEach(sortedUniqueTimes, (slotMs, index) => {
    const neighbor = get(sortedUniqueTimes, index + 1)
    if (typeof neighbor === 'number') {
      nextBySlot.set(slotMs, neighbor)
    }
  })
  return nextBySlot
}

function nextSlotMsFor(
  nextBySlot: Map<number, number>,
  slotMs: number,
  trailingNextSlotMs?: number,
): number | undefined {
  const neighbor = nextBySlot.get(slotMs)
  if (typeof neighbor === 'number') return neighbor
  return trailingNextSlotMs
}

export function parseSlotOutcome(raw: unknown): SlotOutcome | undefined {
  return parseClosed(SLOT_OUTCOME, raw)
}

function normalizeMaterialized(materialized: SlotOutcomeCandidate[] | undefined): SlotOutcomeCandidate[] {
  return compact(
    map(materialized, (row) => {
      const slot = get(row, 'slot')
      if (typeof slot !== 'number') return undefined
      return { slot, outcome: parseSlotOutcome(get(row, 'outcome')) }
    }),
  )
}

function slotWindowBoundsFromWindow(
  slotMs: number,
  slotWindow: SlotWindow,
  nextSlotMs?: number,
): { startMs: number; endMs: number } {
  const timezone = slotTimezone(slotWindow)
  const freq = get(slotWindow, 'freq')
  const interval = get(slotWindow, 'interval')
  const startMs = isSubDailySlotWindow(slotWindow) ? slotMs : startOfLocalDay(slotMs, timezone)
  if (freq === 'weekly') {
    return { startMs, endMs: endOfLocalWeek(slotMs, timezone) }
  }
  if (freq === 'monthly') {
    return {
      startMs,
      endMs: interval === 3 ? endOfLocalQuarter(slotMs, timezone) : endOfLocalMonth(slotMs, timezone),
    }
  }
  if (freq === 'yearly') {
    return { startMs, endMs: endOfLocalYear(slotMs, timezone) }
  }
  if (isSubDailySlotWindow(slotWindow) && typeof nextSlotMs === 'number') {
    return { startMs, endMs: nextSlotMs - 1 }
  }
  return { startMs, endMs: endOfLocalDay(slotMs, timezone) }
}

export function slotWindowEndMs(
  slotMs: number,
  recurrence: Pick<RecurrenceConfig, 'rrule' | 'timezone'>,
  nextSlotMs?: number,
): number {
  return get(slotWindowBoundsFromWindow(slotMs, slotWindowFromRecurrence(recurrence), nextSlotMs), 'endMs')
}

function isSlotWindowStartedFromWindow(slotMs: number, slotWindow: SlotWindow, nowMs: number): boolean {
  return nowMs >= get(slotWindowBoundsFromWindow(slotMs, slotWindow), 'startMs')
}

function isSlotWindowOpenFromWindow(
  slotMs: number,
  slotWindow: SlotWindow,
  nowMs: number,
  nextSlotMs?: number,
): boolean {
  const bounds = slotWindowBoundsFromWindow(slotMs, slotWindow, nextSlotMs)
  return nowMs >= get(bounds, 'startMs') && nowMs <= get(bounds, 'endMs')
}

export function isSlotWindowStarted(
  slotMs: number,
  recurrence: Pick<RecurrenceConfig, 'rrule' | 'timezone'>,
  nowMs: number,
): boolean {
  return isSlotWindowStartedFromWindow(slotMs, slotWindowFromRecurrence(recurrence), nowMs)
}

/** A tracked Slot whose window has not started. The server refuses to complete one. */
export function isFutureSlot(
  task: Parameters<typeof seriesState>[0] & { status?: string; dueTime?: number | null },
  nowMs: number,
): boolean {
  const dueTime = get(task, 'dueTime')
  return (
    get(task, 'status') === TaskStatus.active &&
    typeof dueTime === 'number' &&
    get(seriesState(task, nowMs), 'countsMissedOccurrences') &&
    !isSlotWindowStarted(dueTime, get(task, 'recurrence') as RecurrenceConfig, nowMs)
  )
}

export function isSlotOpenForCheckIn(
  slotMs: number,
  recurrence: Pick<RecurrenceConfig, 'rrule' | 'timezone'>,
  nowMs: number,
  nextSlotMs?: number,
): boolean {
  return isSlotWindowOpenFromWindow(slotMs, slotWindowFromRecurrence(recurrence), nowMs, nextSlotMs)
}

function classifySlotOutcomeFromFacts(facts: {
  materialized?: SlotOutcome
  windowStarted: boolean
  windowOpen: boolean
  inTrackingInterval: boolean
}): SlotOutcome {
  const materialized = parseSlotOutcome(get(facts, 'materialized'))
  if (materialized) {
    return materialized
  }
  if (!get(facts, 'windowStarted')) {
    return SLOT_OUTCOME.pending
  }
  if (get(facts, 'windowOpen')) {
    return SLOT_OUTCOME.pending
  }
  if (get(facts, 'inTrackingInterval')) {
    return SLOT_OUTCOME.missed
  }
  return SLOT_OUTCOME.pending
}

type ClassifySlotResult = {
  outcome: SlotOutcome
  windowStarted: boolean
  windowOpen: boolean
}

function classifySlot(facts: {
  slotMs: number
  nowMs: number
  slotWindow: SlotWindow
  trackingIntervals: TrackingInterval[]
  materialized?: SlotOutcome
  nextSlotMs?: number
}): ClassifySlotResult {
  const slotMs = get(facts, 'slotMs')
  const nowMs = get(facts, 'nowMs')
  const slotWindow = get(facts, 'slotWindow')
  const nextSlotMs = get(facts, 'nextSlotMs')
  const windowStarted = isSlotWindowStartedFromWindow(slotMs, slotWindow, nowMs)
  const windowOpen = isSlotWindowOpenFromWindow(slotMs, slotWindow, nowMs, nextSlotMs)
  return {
    outcome: classifySlotOutcomeFromFacts({
      materialized: get(facts, 'materialized'),
      windowStarted,
      windowOpen,
      inTrackingInterval: isSlotInTrackingIntervals(slotMs, get(facts, 'trackingIntervals')),
    }),
    windowStarted,
    windowOpen,
  }
}

function classifySlotList(facts: {
  slotTimes: number[]
  nowMs: number
  slotWindow: SlotWindow
  trackingIntervals: TrackingInterval[]
  materialized?: SlotOutcomeCandidate[]
  nextBySlot: Map<number, number>
  trailingNextSlotMs?: number
}): SlotOutcomeCandidate[] {
  const slotTimes = get(facts, 'slotTimes')
  const nowMs = get(facts, 'nowMs')
  const slotWindow = get(facts, 'slotWindow')
  const trackingIntervals = get(facts, 'trackingIntervals')
  const materialized = get(facts, 'materialized')
  const nextBySlot = get(facts, 'nextBySlot')
  const trailingNextSlotMs = get(facts, 'trailingNextSlotMs')
  const materializedBySlot = new Map<number, SlotOutcome | undefined>()
  forEach(materialized, (row) => {
    const slot = get(row, 'slot')
    if (typeof slot === 'number' && !materializedBySlot.has(slot)) {
      materializedBySlot.set(slot, get(row, 'outcome'))
    }
  })
  return map(slotTimes, (slotMs) => ({
    slot: slotMs,
    outcome: get(
      classifySlot({
        slotMs,
        nowMs,
        slotWindow,
        trackingIntervals,
        materialized: materializedBySlot.get(slotMs),
        nextSlotMs: nextSlotMsFor(nextBySlot, slotMs, trailingNextSlotMs),
      }),
      'outcome',
    ),
  }))
}

function findCurrentOpenSlot<T extends SlotOutcomeCandidate>(
  slots: T[],
  slotWindow: SlotWindow,
  nowMs: number,
  nextBySlot: Map<number, number>,
  trailingNextSlotMs?: number,
): T | null {
  const openPending = filter(
    slots,
    (slot) =>
      get(slot, 'outcome') === SLOT_OUTCOME.pending &&
      isSlotWindowOpenFromWindow(
        get(slot, 'slot'),
        slotWindow,
        nowMs,
        nextSlotMsFor(nextBySlot, get(slot, 'slot'), trailingNextSlotMs),
      ),
  )
  const dueOpenPending = filter(openPending, (slot) => get(slot, 'slot') <= nowMs)
  return maxBy(dueOpenPending.length > 0 ? dueOpenPending : openPending, (slot) => get(slot, 'slot')) ?? null
}

const timesToClassify = (facts: {
  scheduledTimes: number[]
  nowMs: number
  slotWindow: SlotWindow
  trackingIntervals: TrackingInterval[]
  materialized?: SlotOutcomeCandidate[]
  nextBySlot: Map<number, number>
  trailingNextSlotMs?: number
}): number[] => {
  const scheduledTimes = get(facts, 'scheduledTimes')
  const nowMs = get(facts, 'nowMs')
  const slotWindow = get(facts, 'slotWindow')
  const trackingIntervals = get(facts, 'trackingIntervals')
  const materialized = get(facts, 'materialized')
  const nextBySlot = get(facts, 'nextBySlot')
  const trailingNextSlotMs = get(facts, 'trailingNextSlotMs')

  const slotInWindow = (slotMs: number): boolean =>
    isSlotInTrackingIntervals(slotMs, trackingIntervals) ||
    isSlotWindowOpenFromWindow(slotMs, slotWindow, nowMs, nextSlotMsFor(nextBySlot, slotMs, trailingNextSlotMs))

  const scheduledInWindow = filter(scheduledTimes, slotInWindow)
  const materializedInWindow = filter(
    map(materialized, (row) => get(row, 'slot')),
    (slotMs) => typeof slotMs === 'number' && slotInWindow(slotMs),
  )

  return sortBy(uniq(concat(scheduledInWindow, materializedInWindow)))
}

export function slotTimeline(facts: {
  scheduledTimes: number[]
  nowMs: number
  head: Pick<Task, 'recurrence' | 'externalSource' | 'tracking'>
  materialized?: SlotOutcomeCandidate[]
  windowStart?: number
  windowEnd?: number
  trailingNextSlotMs?: number
}): {
  slots: SlotOutcomeCandidate[]
  currentOpenSlot: SlotOutcomeCandidate | null
  overviewSlots: SlotOutcomeCandidate[]
} {
  const nowMs = get(facts, 'nowMs')
  const head = get(facts, 'head')
  const slotWindow = slotWindowFromRecurrence(get(head, 'recurrence'))
  const trackingIntervals = get(seriesState(head), 'karineOwned')
    ? normalizeTrackingIntervals(get(head, 'tracking'))
    : []
  const materialized = normalizeMaterialized(get(facts, 'materialized'))
  const windowStart = get(facts, 'windowStart')
  const windowEnd = get(facts, 'windowEnd')
  const trailingNextSlotMs = get(facts, 'trailingNextSlotMs')
  const scheduledTimes = sortBy(uniq(get(facts, 'scheduledTimes')))
  const nextBySlot = nextSlotBySlotFromSortedUnique(scheduledTimes)
  const slotTimes = timesToClassify({
    scheduledTimes,
    nowMs,
    slotWindow,
    trackingIntervals,
    materialized,
    nextBySlot,
    trailingNextSlotMs,
  })

  const classified = classifySlotList({
    slotTimes,
    nowMs,
    slotWindow,
    trackingIntervals,
    materialized,
    nextBySlot,
    trailingNextSlotMs,
  })

  const materializedSlots = new Set(map(materialized, (row) => get(row, 'slot')))

  const slots = filter(classified, (slot) => {
    const slotMs = get(slot, 'slot')
    if (!materializedSlots.has(slotMs) && !isSlotWindowStartedFromWindow(slotMs, slotWindow, nowMs)) {
      return false
    }
    if (typeof windowStart === 'number' && slotMs < windowStart) return false
    if (typeof windowEnd === 'number' && slotMs >= windowEnd) return false
    return true
  })

  const currentOpenSlot = findCurrentOpenSlot(classified, slotWindow, nowMs, nextBySlot, trailingNextSlotMs)
  const overviewSlots = habitsOverviewStrip({
    slots,
    nowMs,
    slotWindow,
    nextBySlot,
    trailingNextSlotMs,
  })

  return { slots, currentOpenSlot, overviewSlots }
}

function habitsOverviewStrip(facts: {
  slots: SlotOutcomeCandidate[]
  nowMs: number
  slotWindow: SlotWindow
  nextBySlot: Map<number, number>
  trailingNextSlotMs?: number
}): SlotOutcomeCandidate[] {
  const slots = get(facts, 'slots')
  const nowMs = get(facts, 'nowMs')
  const slotWindow = get(facts, 'slotWindow')
  const nextBySlot = get(facts, 'nextBySlot')
  const trailingNextSlotMs = get(facts, 'trailingNextSlotMs')
  const overviewVisible = filter(slots, (slot) => {
    const slotMs = get(slot, 'slot')
    if (slotMs <= nowMs) return true
    return (
      get(slot, 'outcome') === SLOT_OUTCOME.pending &&
      isSlotWindowOpenFromWindow(slotMs, slotWindow, nowMs, nextSlotMsFor(nextBySlot, slotMs, trailingNextSlotMs))
    )
  })
  return takeRight(
    sortBy(overviewVisible, (slot) => get(slot, 'slot')),
    HABITS_OVERVIEW_SLOT_COUNT,
  )
}

export function countSlotOutcomes(slots: Array<Pick<SlotOutcomeCandidate, 'outcome'>>): {
  completed: number
  missed: number
  pending: number
} {
  return reduce(
    slots,
    (acc, slot) => {
      if (get(slot, 'outcome') === SLOT_OUTCOME.completed) acc.completed += 1
      if (get(slot, 'outcome') === SLOT_OUTCOME.missed) acc.missed += 1
      if (get(slot, 'outcome') === SLOT_OUTCOME.pending) acc.pending += 1
      return acc
    },
    { completed: 0, missed: 0, pending: 0 },
  )
}
