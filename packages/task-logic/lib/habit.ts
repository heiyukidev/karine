import { addLocalDays, startOfLocalDay } from '@karine/datetime'
import { assign, concat, filter, find, get, last, map, sortBy } from 'lodash'
import { DateTime } from 'luxon'

export type HabitPhase = 'active' | 'ended' | 'archived'

export type CalendarPeriodFreq = 'daily' | 'weekly' | 'monthly' | 'yearly'

export type CalendarPeriodRule = {
  freq: CalendarPeriodFreq
  interval: number
}

export type HabitCheckSource =
  | { kind: 'done' }
  | { kind: 'addToPeriod' }
  | { kind: 'taskComplete'; taskId: string; completeId: string }

export type HabitCheck = {
  id: string
  at: number
  counts: boolean
  source: HabitCheckSource
}

export type HabitSnapshot = {
  phase: HabitPhase
  period: CalendarPeriodRule
  target: number
  checks: HabitCheck[]
}

export type PeriodCount = {
  startMs: number
  endMs: number
  count: number
  target: number
}

export type HabitCheckRefusal =
  | 'phase_ended'
  | 'phase_archived'
  | 'future_period'
  | 'not_period_start'
  | 'missing_check'
  | 'already_reversed'
  | 'no_counting_check'

export type HabitCheckResult = { ok: true; snapshot: HabitSnapshot } | { ok: false; reason: HabitCheckRefusal }

type PeriodBounds = {
  startMs: number
  endMs: number
}

type BoundsForFreq = (interval: number, ms: number, timezone: string) => PeriodBounds

const MS_PER_DAY = 86_400_000

const floorDiv = (value: number, divisor: number): number => Math.floor(value / divisor)

const zoned = (ms: number, timezone: string): DateTime => DateTime.fromMillis(ms, { zone: timezone })

const civilDayIndex = (ms: number, timezone: string): number => {
  const dt = zoned(ms, timezone)
  return Math.floor(Date.UTC(dt.year, dt.month - 1, dt.day) / MS_PER_DAY)
}

const localMidnight = (timezone: string, year: number, month: number, day: number): number =>
  DateTime.fromObject({ year, month, day }, { zone: timezone }).toMillis()

const epochMidnight = (timezone: string): number => localMidnight(timezone, 1970, 1, 1)

const inclusiveEnd = (exclusiveEndMs: number): number => exclusiveEndMs - 1

const startOfIsoWeek = (ms: number, timezone: string): number => {
  const weekday = zoned(ms, timezone).weekday
  return addLocalDays(startOfLocalDay(ms, timezone), 1 - weekday, timezone)
}

const dailyBounds = (interval: number, ms: number, timezone: string): PeriodBounds => {
  const epoch = epochMidnight(timezone)
  const dayIndex = civilDayIndex(ms, timezone) - civilDayIndex(epoch, timezone)
  const startDay = floorDiv(dayIndex, interval) * interval
  const startMs = addLocalDays(epoch, startDay, timezone)
  return { startMs, endMs: inclusiveEnd(addLocalDays(startMs, interval, timezone)) }
}

const weeklyBounds = (interval: number, ms: number, timezone: string): PeriodBounds => {
  const anchor = startOfIsoWeek(epochMidnight(timezone), timezone)
  const weekStart = startOfIsoWeek(ms, timezone)
  const days = civilDayIndex(weekStart, timezone) - civilDayIndex(anchor, timezone)
  const weekIndex = Math.round(days / 7)
  const startWeek = floorDiv(weekIndex, interval) * interval
  const startMs = addLocalDays(anchor, startWeek * 7, timezone)
  return { startMs, endMs: inclusiveEnd(addLocalDays(startMs, interval * 7, timezone)) }
}

const monthlyBounds = (interval: number, ms: number, timezone: string): PeriodBounds => {
  const dt = zoned(ms, timezone)
  const monthIndex = (dt.year - 1970) * 12 + (dt.month - 1)
  const startMonthIndex = floorDiv(monthIndex, interval) * interval
  const startYear = 1970 + floorDiv(startMonthIndex, 12)
  const startMonth = startMonthIndex - floorDiv(startMonthIndex, 12) * 12 + 1
  const startMs = localMidnight(timezone, startYear, startMonth, 1)
  const endExclusive = DateTime.fromObject({ year: startYear, month: startMonth, day: 1 }, { zone: timezone })
    .plus({ months: interval })
    .toMillis()
  return { startMs, endMs: inclusiveEnd(endExclusive) }
}

const yearlyBounds = (interval: number, ms: number, timezone: string): PeriodBounds => {
  const yearIndex = zoned(ms, timezone).year - 1970
  const startYear = 1970 + floorDiv(yearIndex, interval) * interval
  const startMs = localMidnight(timezone, startYear, 1, 1)
  return { startMs, endMs: inclusiveEnd(localMidnight(timezone, startYear + interval, 1, 1)) }
}

const PERIOD_BOUNDS_BY_FREQ: Record<CalendarPeriodFreq, BoundsForFreq> = {
  daily: dailyBounds,
  weekly: weeklyBounds,
  monthly: monthlyBounds,
  yearly: yearlyBounds,
}

const periodBounds = (rule: CalendarPeriodRule, ms: number, timezone: string): PeriodBounds => {
  const boundsFor = get(PERIOD_BOUNDS_BY_FREQ, rule.freq)
  return boundsFor(rule.interval, ms, timezone)
}

const contains = (bounds: PeriodBounds, at: number): boolean => at >= bounds.startMs && at <= bounds.endMs

const countingInPeriod = (checks: HabitCheck[], bounds: PeriodBounds): HabitCheck[] =>
  filter(checks, (check) => check.counts && contains(bounds, check.at))

const withChecks = (snapshot: HabitSnapshot, checks: HabitCheck[]): HabitSnapshot => assign({}, snapshot, { checks })

const appendDone = (snapshot: HabitSnapshot, id: string, at: number): HabitSnapshot =>
  withChecks(
    snapshot,
    concat(snapshot.checks, {
      id,
      at,
      counts: true,
      source: { kind: 'done' },
    }),
  )

const refuseClosed = (phase: HabitPhase): HabitCheckResult | undefined => {
  if (phase === 'ended') return { ok: false, reason: 'phase_ended' }
  if (phase === 'archived') return { ok: false, reason: 'phase_archived' }
  return undefined
}

export const periodCount = (snapshot: HabitSnapshot, nowMs: number, timezone: string): PeriodCount => {
  const bounds = periodBounds(snapshot.period, nowMs, timezone)
  return {
    startMs: bounds.startMs,
    endMs: bounds.endMs,
    count: countingInPeriod(snapshot.checks, bounds).length,
    target: snapshot.target,
  }
}

/**
 * The count of the last finished calendar period: the one ending just before the period that holds `nowMs`.
 * Closed periods store no target, so the snapshot's current target stands in for it.
 */
export const lastFinishedPeriodCount = (snapshot: HabitSnapshot, nowMs: number, timezone: string): PeriodCount =>
  periodCount(snapshot, periodBounds(snapshot.period, nowMs, timezone).startMs - 1, timezone)

export const markDone = (
  snapshot: HabitSnapshot,
  nowMs: number,
  timezone: string,
  checkId: string,
): HabitCheckResult => {
  const refused = refuseClosed(snapshot.phase)
  if (refused) return refused
  return { ok: true, snapshot: appendDone(snapshot, checkId, nowMs) }
}

export const addCheckToPeriod = (
  snapshot: HabitSnapshot,
  periodStartMs: number,
  nowMs: number,
  timezone: string,
  checkId: string,
): HabitCheckResult => {
  const refused = refuseClosed(snapshot.phase)
  if (refused) return refused
  const bounds = periodBounds(snapshot.period, periodStartMs, timezone)
  if (bounds.startMs !== periodStartMs) return { ok: false, reason: 'not_period_start' }
  if (periodStartMs > nowMs) return { ok: false, reason: 'future_period' }
  return { ok: true, snapshot: appendDone(snapshot, checkId, periodStartMs) }
}

const reverseCheck = (snapshot: HabitSnapshot, target: HabitCheck): HabitSnapshot =>
  withChecks(
    snapshot,
    map(snapshot.checks, (check) =>
      check === target ? { id: check.id, at: check.at, counts: false, source: check.source } : check,
    ),
  )

export const undoCheck = (
  snapshot: HabitSnapshot,
  nowMs: number,
  timezone: string,
  checkId?: string,
): HabitCheckResult => {
  if (checkId === undefined) {
    const bounds = periodBounds(snapshot.period, nowMs, timezone)
    const latest = last(sortBy(countingInPeriod(snapshot.checks, bounds), (check) => check.at))
    if (!latest) return { ok: false, reason: 'no_counting_check' }
    return { ok: true, snapshot: reverseCheck(snapshot, latest) }
  }
  const target = find(snapshot.checks, (check) => check.id === checkId)
  if (!target) return { ok: false, reason: 'missing_check' }
  if (!target.counts) return { ok: false, reason: 'already_reversed' }
  return { ok: true, snapshot: reverseCheck(snapshot, target) }
}
