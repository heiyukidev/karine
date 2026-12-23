import { addLocalDays, atLocalTime, startOfLocalDay } from '@karine/datetime'
import {
  REVIEW_DECISION,
  REVIEW_KIND,
  isValidReviewTime,
  type ReviewDecision,
  type ReviewCompletion,
  type ReviewKind,
  type ReviewTime,
  type ReviewTimes,
} from '@karine/types/catch-up'
import { filter, map, padStart, some } from 'lodash'
import { DateTime } from 'luxon'

export type ReviewSeasonInput = {
  nowMs: number
  timezone: string
  reviewTimes: ReviewTimes
  completions: readonly ReviewCompletion[]
}

const REVIEW_KINDS: readonly ReviewKind[] = [REVIEW_KIND.startTheDay, REVIEW_KIND.closeOut, REVIEW_KIND.weeklyReview]

/**
 * The start of a kind's current period: today for Start the day and Close out, this ISO week (Monday first)
 * for Weekly review. A new period is a new Review.
 */
export const reviewPeriodStart = (kind: ReviewKind, nowMs: number, timezone: string): number =>
  kind === REVIEW_KIND.weeklyReview
    ? DateTime.fromMillis(nowMs, { zone: timezone }).startOf('week').toMillis()
    : startOfLocalDay(nowMs, timezone)

/**
 * A kind's current period and the moment it comes into season within it.
 * Start the day and Close out: today. Weekly review: this ISO week, Monday first.
 */
const reviewPeriod = (
  kind: ReviewKind,
  { nowMs, timezone, reviewTimes }: Omit<ReviewSeasonInput, 'completions'>,
): { periodStart: number; seasonStart: number } => {
  if (kind === REVIEW_KIND.weeklyReview) {
    const weekly = reviewTimes.weeklyReview
    const weekStart = DateTime.fromMillis(nowMs, { zone: timezone }).startOf('week')
    const day = weekStart.plus({ days: weekly.weekday - 1 }).toMillis()
    return { periodStart: weekStart.toMillis(), seasonStart: atLocalTime(day, timezone, weekly) }
  }
  const time = kind === REVIEW_KIND.startTheDay ? reviewTimes.startTheDay : reviewTimes.closeOut
  return { periodStart: startOfLocalDay(nowMs, timezone), seasonStart: atLocalTime(nowMs, timezone, time) }
}

/**
 * In season: the kind's time has passed in its current period (today, or this week for
 * Weekly review) and no Review completion of that kind falls in that period.
 */
export function isReviewKindInSeason(kind: ReviewKind, input: ReviewSeasonInput): boolean {
  const { periodStart, seasonStart } = reviewPeriod(kind, input)
  if (input.nowMs < seasonStart) return false
  return !some(input.completions, (row) => row.kind === kind && row.completedAt >= periodStart)
}

/**
 * Leaving a Review without End review records a dismissal only for a kind in season: a peek
 * before its time, or at a kind already completed this period, records nothing. Undefined
 * while the user's Review times and completions load.
 */
export function shouldRecordLeaveDismissal(kind: ReviewKind, input: ReviewSeasonInput | undefined): boolean {
  return input !== undefined && isReviewKindInSeason(kind, input)
}

/** The Review kinds in season now, in Start the day, Close out, Weekly review order. */
export function reviewKindsInSeason(input: ReviewSeasonInput): ReviewKind[] {
  return filter(REVIEW_KINDS, (kind) => isReviewKindInSeason(kind, input))
}

/** `HH:mm`, the value a time input shows. */
export function reviewTimeValue(time: ReviewTime): string {
  return `${padStart(String(time.hour), 2, '0')}:${padStart(String(time.minute), 2, '0')}`
}

/** Reads a time input's `HH:mm`; undefined when it is not a wall clock. */
export function parseReviewTimeValue(value: string): ReviewTime | undefined {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return undefined
  const time = { hour: Number(match[1]), minute: Number(match[2]) }
  return isValidReviewTime(time) ? time : undefined
}

const WEEKDAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

/** Weekly review day choices, ISO weekday first. */
export const REVIEW_WEEKDAY_OPTIONS: ReadonlyArray<{ weekday: number; label: string }> = map(
  WEEKDAY_LABELS,
  (label, index) => ({ weekday: index + 1, label }),
)

const isLocalMidnight = (ms: number, tz: string): boolean => startOfLocalDay(ms, tz) === ms

/** New start on `dayStartMs`: a day-level start (or none) lands on the day; a time-specific one keeps its clock. */
const startOnLocalDay = (currentStart: number | undefined, dayStartMs: number, tz: string): number => {
  if (typeof currentStart !== 'number' || isLocalMidnight(currentStart, tz)) return dayStartMs
  const clock = DateTime.fromMillis(currentStart, { zone: tz })
  return atLocalTime(dayStartMs, tz, {
    hour: clock.hour,
    minute: clock.minute,
    second: clock.second,
    millisecond: clock.millisecond,
  })
}

const parsePickedLocalDay = (date: string | undefined, tz: string): number => {
  const picked = date ? DateTime.fromISO(date, { zone: tz }) : undefined
  if (!picked?.isValid || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) {
    throw new Error('pickDate needs a date as YYYY-MM-DD')
  }
  return picked.startOf('day').toMillis()
}

/**
 * The Task write patch for a Review date move (`tomorrow`, `pickDate`, `clearDate`); the end keeps
 * its distance from the start. Convex applies it; mobile imprints it on the Device copy.
 */
export const reviewDateMovePatch = (
  task: { dueTime?: number; endTime?: number },
  decision: ReviewDecision,
  params: { nowMs: number; tz: string; date?: string },
): { dueTime: number | null; endTime?: number | null } => {
  if (decision === REVIEW_DECISION.clearDate) {
    return typeof task.endTime === 'number' ? { dueTime: null, endTime: null } : { dueTime: null }
  }
  const dayStart =
    decision === REVIEW_DECISION.tomorrow
      ? addLocalDays(params.nowMs, 1, params.tz)
      : parsePickedLocalDay(params.date, params.tz)
  const dueTime = startOnLocalDay(task.dueTime, dayStart, params.tz)
  if (typeof task.endTime === 'number' && typeof task.dueTime === 'number') {
    return { dueTime, endTime: dueTime + (task.endTime - task.dueTime) }
  }
  return { dueTime }
}
