import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { DEFAULT_REVIEW_TIMES, REVIEW_KIND, type ReviewCompletion, type ReviewTimes } from '@karine/types/catch-up'
import {
  REVIEW_WEEKDAY_OPTIONS,
  isReviewKindInSeason,
  parseReviewTimeValue,
  reviewDateMovePatch,
  reviewKindsInSeason,
  reviewPeriodStart,
  reviewTimeValue,
  shouldRecordLeaveDismissal,
} from '../review-season'

const TIMEZONE = 'Europe/Paris'

/** 2026-10-26 is a Monday; 2026-10-30 a Friday. */
const at = (day: number, hour: number, minute = 0, month = 10) =>
  DateTime.fromObject({ year: 2026, month, day, hour, minute }, { zone: TIMEZONE }).toMillis()

const season = (nowMs: number, completions: ReviewCompletion[] = [], reviewTimes: ReviewTimes = DEFAULT_REVIEW_TIMES) =>
  reviewKindsInSeason({ nowMs, timezone: TIMEZONE, reviewTimes, completions })

describe('Review in season', () => {
  it('brings Start the day into season at 09:00 and Close out at 17:00 by default', () => {
    expect(season(at(27, 8, 59))).toEqual([])
    expect(season(at(27, 9, 0))).toEqual(['startTheDay'])
    expect(season(at(27, 16, 59))).toEqual(['startTheDay'])
    expect(season(at(27, 17, 0))).toEqual(['startTheDay', 'closeOut'])
  })

  it('follows the user Review times', () => {
    const reviewTimes = { ...DEFAULT_REVIEW_TIMES, startTheDay: { hour: 6, minute: 30 } }
    expect(season(at(27, 6, 29), [], reviewTimes)).toEqual([])
    expect(season(at(27, 6, 30), [], reviewTimes)).toEqual(['startTheDay'])
  })

  it('takes a kind out of season for the rest of the day once completed today, not yesterday', () => {
    const completedYesterday = [{ kind: 'startTheDay' as const, completedAt: at(26, 9, 15) }]
    expect(season(at(27, 10), completedYesterday)).toEqual(['startTheDay'])

    const completedToday = [{ kind: 'startTheDay' as const, completedAt: at(27, 9, 15) }]
    expect(season(at(27, 10), completedToday)).toEqual([])
    expect(season(at(27, 23, 59), completedToday)).toEqual(['closeOut'])
    expect(season(at(28, 9), completedToday)).toEqual(['startTheDay'])
  })

  it('counts a completion early in the day, before the time, for the whole day', () => {
    const completedEarly = [{ kind: 'closeOut' as const, completedAt: at(27, 8) }]
    expect(
      isReviewKindInSeason('closeOut', {
        nowMs: at(27, 18),
        timezone: TIMEZONE,
        reviewTimes: DEFAULT_REVIEW_TIMES,
        completions: completedEarly,
      }),
    ).toBe(false)
  })

  it('brings Weekly review into season on Friday 17:00 by default and keeps it through Sunday', () => {
    expect(season(at(30, 16, 59))).not.toContain('weeklyReview')
    expect(season(at(30, 17, 0))).toContain('weeklyReview')
    expect(season(at(1, 12, 0, 11))).toContain('weeklyReview')
    expect(season(at(26, 12))).not.toContain('weeklyReview')
  })

  it('reads Weekly review completion per ISO week, across the week boundary', () => {
    const lastFriday = [{ kind: 'weeklyReview' as const, completedAt: at(23, 17, 30) }]
    expect(season(at(30, 17, 30), lastFriday)).toContain('weeklyReview')

    const thisFriday = [{ kind: 'weeklyReview' as const, completedAt: at(30, 17, 30) }]
    expect(season(at(1, 20, 0, 11), thisFriday)).not.toContain('weeklyReview')
    expect(season(at(6, 17, 0, 11), thisFriday)).toContain('weeklyReview')
  })

  it('reads a Sunday Weekly review time as the last day of the ISO week', () => {
    const reviewTimes = { ...DEFAULT_REVIEW_TIMES, weeklyReview: { weekday: 7, hour: 20, minute: 0 } }
    expect(season(at(31, 20), [], reviewTimes)).not.toContain('weeklyReview')
    expect(season(at(1, 20, 0, 11), [], reviewTimes)).toContain('weeklyReview')
    expect(season(at(2, 9, 0, 11), [], reviewTimes)).not.toContain('weeklyReview')
  })
})

describe('Review time values', () => {
  it('round-trips a wall clock through HH:mm', () => {
    expect(reviewTimeValue({ hour: 7, minute: 5 })).toBe('07:05')
    expect(parseReviewTimeValue('07:05')).toEqual({ hour: 7, minute: 5 })
    expect(parseReviewTimeValue('24:00')).toBeUndefined()
    expect(parseReviewTimeValue('')).toBeUndefined()
  })

  it('lists weekdays Monday first with ISO numbers', () => {
    expect(REVIEW_WEEKDAY_OPTIONS[0]).toEqual({ weekday: 1, label: 'Monday' })
    expect(REVIEW_WEEKDAY_OPTIONS[4]).toEqual({ weekday: 5, label: 'Friday' })
  })
})

describe('reviewDateMovePatch', () => {
  const tz = TIMEZONE

  it('moves a day-level start to tomorrow', () => {
    expect(reviewDateMovePatch({ dueTime: at(26, 0) }, 'tomorrow', { nowMs: at(27, 18), tz })).toEqual({
      dueTime: at(28, 0),
    })
  })

  it('keeps a time-specific clock and the end distance on a picked day', () => {
    const patch = reviewDateMovePatch({ dueTime: at(26, 14, 30), endTime: at(26, 15, 30) }, 'pickDate', {
      nowMs: at(27, 18),
      tz,
      date: '2026-10-29',
    })
    expect(patch).toEqual({ dueTime: at(29, 14, 30), endTime: at(29, 15, 30) })
  })

  it('refuses a pick without a YYYY-MM-DD day', () => {
    expect(() => reviewDateMovePatch({}, 'pickDate', { nowMs: at(27, 18), tz, date: '29/10' })).toThrow()
  })
})

describe('Leaving a Review', () => {
  const leave = (
    kind: 'startTheDay' | 'closeOut' | 'weeklyReview',
    nowMs: number,
    completions: ReviewCompletion[] = [],
  ) => shouldRecordLeaveDismissal(kind, { nowMs, timezone: TIMEZONE, reviewTimes: DEFAULT_REVIEW_TIMES, completions })

  it('records nothing for a peek before the kind comes into season', () => {
    expect(leave('closeOut', at(27, 10))).toBe(false)
    expect(leave('weeklyReview', at(29, 18))).toBe(false)
  })

  it('records a dismissal once the kind is in season', () => {
    expect(leave('closeOut', at(27, 17))).toBe(true)
    expect(leave('weeklyReview', at(30, 17))).toBe(true)
  })

  it('records nothing for a kind already completed in its period, on any device', () => {
    expect(leave('closeOut', at(27, 18), [{ kind: 'closeOut', completedAt: at(27, 17, 30) }])).toBe(false)
  })

  it('records nothing while the Review times and completions have not loaded', () => {
    expect(shouldRecordLeaveDismissal('startTheDay', undefined)).toBe(false)
  })
})

describe('reviewPeriodStart', () => {
  it('starts a new Start the day and Close out period at local midnight', () => {
    expect(reviewPeriodStart(REVIEW_KIND.closeOut, at(27, 23, 59), TIMEZONE)).toBe(at(27, 0))
    expect(reviewPeriodStart(REVIEW_KIND.closeOut, at(28, 0, 1), TIMEZONE)).toBe(at(28, 0))
    expect(reviewPeriodStart(REVIEW_KIND.startTheDay, at(28, 9), TIMEZONE)).toBe(at(28, 0))
  })

  it('keeps one Weekly review period from Monday to Sunday', () => {
    expect(reviewPeriodStart(REVIEW_KIND.weeklyReview, at(30, 18), TIMEZONE)).toBe(at(26, 0))
    expect(reviewPeriodStart(REVIEW_KIND.weeklyReview, at(26, 0, 1), TIMEZONE)).toBe(at(26, 0))
    expect(reviewPeriodStart(REVIEW_KIND.weeklyReview, at(2, 8, 0, 11), TIMEZONE)).toBe(at(2, 0, 0, 11))
  })
})
