import { describe, expect, it } from 'vitest'
import { map } from 'lodash'
import {
  CATCH_UP_DECISION,
  DEFAULT_REVIEW_TIMES,
  REVIEW_DECISION,
  isValidReviewTime,
  isValidWeeklyReviewTime,
  resolveReviewTimes,
  REVIEW_KIND,
  parseReviewDecision,
  parseReviewKind,
  reviewAttentionWriteFromDecision,
  reviewDecisionFromCatchUpDecision,
  reviewKindOffersDecision,
  lowerHabitTargetRefusal,
  MISSED_HABIT_TARGET_DECISION,
  parseMissedHabitTargetDecision,
  parseWeeklyReviewSection,
  WEEKLY_REVIEW_NO_DATE_CAP,
  WEEKLY_REVIEW_SECTION,
  WEEKLY_REVIEW_SECTIONS,
  WEEKLY_REVIEW_STALE_LIST_DAYS,
  parseStaleListDecision,
  staleListDaysSinceActivity,
  staleListQuietLabel,
} from '../catch-up'

describe('Review vocabulary', () => {
  it('parses Review kinds and rejects UI names', () => {
    expect(parseReviewKind('startTheDay')).toBe(REVIEW_KIND.startTheDay)
    expect(parseReviewKind('closeOut')).toBe(REVIEW_KIND.closeOut)
    expect(parseReviewKind('weeklyReview')).toBe(REVIEW_KIND.weeklyReview)
    expect(parseReviewKind('morning')).toBeUndefined()
  })

  it('reads Catch Up do as today and rejects Delete', () => {
    expect(parseReviewDecision('do')).toBe(REVIEW_DECISION.today)
    expect(parseReviewDecision('pickDate')).toBe(REVIEW_DECISION.pickDate)
    expect(parseReviewDecision('delete')).toBeUndefined()
    expect(reviewDecisionFromCatchUpDecision(CATCH_UP_DECISION.do)).toBe('today')
    expect(reviewDecisionFromCatchUpDecision(CATCH_UP_DECISION.archive)).toBe('archive')
  })

  it('offers today and delay only in Start the day, clear date only in Weekly review', () => {
    expect(reviewKindOffersDecision('startTheDay', 'today')).toBe(true)
    expect(reviewKindOffersDecision('startTheDay', 'tomorrow')).toBe(false)
    expect(reviewKindOffersDecision('startTheDay', 'keep')).toBe(false)
    expect(reviewKindOffersDecision('closeOut', 'today')).toBe(false)
    expect(reviewKindOffersDecision('closeOut', 'delay')).toBe(false)
    expect(reviewKindOffersDecision('closeOut', 'tomorrow')).toBe(true)
    expect(reviewKindOffersDecision('startTheDay', 'clearDate')).toBe(false)
    expect(reviewKindOffersDecision('weeklyReview', 'clearDate')).toBe(true)
  })

  it('writes Attention State for today, delay, and keep only', () => {
    expect(reviewAttentionWriteFromDecision('today')).toBe('do')
    expect(reviewAttentionWriteFromDecision('delay')).toBe('delay')
    expect(reviewAttentionWriteFromDecision('keep')).toBe('keep')
    expect(reviewAttentionWriteFromDecision('tomorrow')).toBeUndefined()
    expect(reviewAttentionWriteFromDecision('done')).toBeUndefined()
  })
})

describe('Weekly review sections', () => {
  it('runs No date, then Stale Lists, then Missed Habit targets, then Paused Series', () => {
    expect(map(WEEKLY_REVIEW_SECTIONS, 'section')).toEqual([
      'noDate',
      'staleLists',
      'missedHabitTargets',
      'pausedSeries',
    ])
    expect(parseWeeklyReviewSection('staleLists')).toBe(WEEKLY_REVIEW_SECTION.staleLists)
    expect(parseWeeklyReviewSection('missedHabitTargets')).toBe(WEEKLY_REVIEW_SECTION.missedHabitTargets)
    expect(WEEKLY_REVIEW_SECTIONS[0]?.sessionCap).toBe(WEEKLY_REVIEW_NO_DATE_CAP)
    expect(WEEKLY_REVIEW_NO_DATE_CAP).toBe(15)
    expect(parseWeeklyReviewSection('pausedSeries')).toBe(WEEKLY_REVIEW_SECTION.pausedSeries)
    expect(parseWeeklyReviewSection('missedHabits')).toBeUndefined()
  })

  it('parses Stale List decisions and counts quiet days', () => {
    expect(parseStaleListDecision('markCollection')).toBe('markCollection')
    expect(parseStaleListDecision('pickDate')).toBeUndefined()
    expect(WEEKLY_REVIEW_STALE_LIST_DAYS).toBe(14)
    const day = 24 * 60 * 60 * 1000
    expect(staleListDaysSinceActivity(0, 15.5 * day)).toBe(15)
    expect(staleListQuietLabel(0, 15.5 * day)).toBe('No activity for 15 days')
    expect(staleListQuietLabel(0, day)).toBe('No activity for 1 day')
  })

  it('parses Missed Habit targets decisions', () => {
    expect(parseMissedHabitTargetDecision('lowerTarget')).toBe(MISSED_HABIT_TARGET_DECISION.lowerTarget)
    expect(parseMissedHabitTargetDecision('archive')).toBeUndefined()
  })

  it('takes a lower target only as a whole number from 1 to below the current target', () => {
    expect(lowerHabitTargetRefusal(3, 2)).toBeUndefined()
    expect(lowerHabitTargetRefusal(3, 1)).toBeUndefined()
    expect(lowerHabitTargetRefusal(3, 3)).toBe('The new target must be lower than 3')
    expect(lowerHabitTargetRefusal(3, 0)).toMatch(/at least 1/)
    expect(lowerHabitTargetRefusal(3, 1.5)).toMatch(/whole number/)
  })
})

describe('Review times', () => {
  it('reads missing kinds as 09:00, 17:00 and Friday 17:00', () => {
    expect(resolveReviewTimes(undefined)).toEqual(DEFAULT_REVIEW_TIMES)
    expect(resolveReviewTimes({ closeOut: { hour: 18, minute: 30 } })).toEqual({
      startTheDay: { hour: 9, minute: 0 },
      closeOut: { hour: 18, minute: 30 },
      weeklyReview: { weekday: 5, hour: 17, minute: 0 },
    })
  })

  it('accepts wall clocks and ISO weekdays only', () => {
    expect(isValidReviewTime({ hour: 0, minute: 0 })).toBe(true)
    expect(isValidReviewTime({ hour: 24, minute: 0 })).toBe(false)
    expect(isValidReviewTime({ hour: 9, minute: 7.5 })).toBe(false)
    expect(isValidWeeklyReviewTime({ weekday: 7, hour: 20, minute: 0 })).toBe(true)
    expect(isValidWeeklyReviewTime({ weekday: 0, hour: 20, minute: 0 })).toBe(false)
  })
})
