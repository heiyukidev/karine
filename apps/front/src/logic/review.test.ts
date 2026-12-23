import { describe, expect, it } from 'vitest'
import { map, uniq } from 'lodash'
import { REVIEW_KIND } from '@karine/types/catch-up'
import {
  reviewEarliestPickDate,
  buildReviewSectionRows,
  orderReviewCards,
  reviewCardDecisionControls,
  reviewDecisionForKey,
  reviewKindFromSlug,
  reviewLocation,
  reviewStackShouldFinish,
  reviewTimePatch,
  weeklyReviewCardCount,
  weeklyReviewCardDecisionControls,
} from './review'

const ME = 'user_me'

describe('buildReviewSectionRows', () => {
  it('always lists all three kinds in canonical order when none is in season', () => {
    const rows = buildReviewSectionRows({ counts: {}, inSeason: [], selectedKind: undefined })
    expect(map(rows, 'label')).toEqual(['Start the day', 'Close out', 'Weekly review'])
    expect(map(rows, 'inSeason')).toEqual([false, false, false])
  })

  it('sorts in-season kinds first and marks them', () => {
    const rows = buildReviewSectionRows({
      counts: { startTheDay: 4, closeOut: 2 },
      inSeason: [REVIEW_KIND.closeOut],
      selectedKind: REVIEW_KIND.startTheDay,
    })
    expect(rows[0]).toEqual({
      kind: 'closeOut',
      label: 'Close out',
      count: 2,
      inSeason: true,
      selected: false,
    })
    expect(rows[1]).toMatchObject({ kind: 'startTheDay', count: 4, inSeason: false, selected: true })
  })

  it('shows Weekly review with its card count when in season', () => {
    const rows = buildReviewSectionRows({
      counts: { weeklyReview: 7 },
      inSeason: [REVIEW_KIND.weeklyReview],
      selectedKind: undefined,
    })
    expect(rows[0]).toEqual({ kind: 'weeklyReview', label: 'Weekly review', count: 7, inSeason: true, selected: false })
    expect(rows[1]).toMatchObject({ kind: 'startTheDay', count: 0 })
  })
})

describe('review routes', () => {
  it('round-trips each kind through its slug', () => {
    expect(reviewLocation('org_1', REVIEW_KIND.closeOut)).toEqual({
      name: 'org-review',
      params: { orgId: 'org_1', kind: 'close-out' },
    })
    expect(reviewKindFromSlug('start-the-day')).toBe('startTheDay')
    expect(reviewKindFromSlug('weekly-review')).toBe('weeklyReview')
    expect(reviewKindFromSlug('catch-up')).toBeUndefined()
  })
})

describe('reviewCardDecisionControls', () => {
  it('gives each offered decision its shortcut', () => {
    const closeOut = reviewCardDecisionControls(REVIEW_KIND.closeOut, { _id: 'task_1', ownerId: ME }, ME)
    expect(map(closeOut, 'key')).toEqual(['m', 'p', 'k', 'd', 'a'])
    const startTheDay = reviewCardDecisionControls(REVIEW_KIND.startTheDay, { _id: 'task_1', ownerId: ME }, ME)
    expect(map(startTheDay, (control) => [control.label, control.key])).toEqual([
      ['Today', 't'],
      ['Delay', 'l'],
      ['Done', 'd'],
      ['Archive', 'a'],
    ])
  })
})

describe('reviewDecisionForKey', () => {
  const controls = reviewCardDecisionControls(REVIEW_KIND.closeOut, { _id: 'task_1', ownerId: ME }, ME)

  it('maps an offered shortcut to its decision, case-insensitively', () => {
    expect(reviewDecisionForKey({ key: 'm' }, controls)).toBe('tomorrow')
    expect(reviewDecisionForKey({ key: 'D' }, controls)).toBe('done')
  })

  it('ignores keys the card does not offer and modified keys', () => {
    expect(reviewDecisionForKey({ key: 't' }, controls)).toBeUndefined()
    expect(reviewDecisionForKey({ key: 'd', metaKey: true }, controls)).toBeUndefined()
  })
})

describe('orderReviewCards', () => {
  it('puts Late cards before cards starting today', () => {
    const cards = orderReviewCards({ overdue: [{ _id: 'a' }], dueToday: [{ _id: 'b' }] })
    expect(cards).toEqual([
      { _id: 'a', bucket: 'late' },
      { _id: 'b', bucket: 'startingToday' },
    ])
    expect(orderReviewCards(undefined)).toEqual([])
  })
})

describe('reviewStackShouldFinish', () => {
  const base = { visibleCount: 0, inFlight: false, decidedCount: 1, completed: false }

  it('finishes once the last decided card is gone and nothing is in flight', () => {
    expect(reviewStackShouldFinish(base)).toBe(true)
  })

  it('does not finish an empty stack the user never decided in, or twice, or mid-write', () => {
    expect(reviewStackShouldFinish({ ...base, decidedCount: 0 })).toBe(false)
    expect(reviewStackShouldFinish({ ...base, completed: true })).toBe(false)
    expect(reviewStackShouldFinish({ ...base, inFlight: true })).toBe(false)
    expect(reviewStackShouldFinish({ ...base, visibleCount: 1 })).toBe(false)
  })
})

describe('reviewEarliestPickDate', () => {
  it('is tomorrow in the user timezone, even when UTC is still on the previous day', () => {
    // 31 Oct 23:30 UTC is already 1 Nov 00:30 in Paris.
    const nowMs = Date.UTC(2026, 9, 31, 23, 30)
    expect(reviewEarliestPickDate(nowMs, 'Europe/Paris')).toBe('2026-11-02')
    expect(reviewEarliestPickDate(nowMs, 'UTC')).toBe('2026-11-01')
  })
})

describe('Weekly review controls', () => {
  it('offers pick date, keep, done and archive on an owned No date Task', () => {
    const controls = weeklyReviewCardDecisionControls('noDate', { _id: 'task_1', ownerId: ME }, ME)
    expect(map(controls, 'label')).toEqual(['Pick date', 'Keep', 'Done', 'Archive'])
    expect(map(controls, 'key')).toEqual(['p', 'k', 'd', 'a'])
  })

  it('offers resume, archive and keep on a Paused Series', () => {
    const controls = weeklyReviewCardDecisionControls('pausedSeries', { _id: 'task_1', ownerId: ME }, ME)
    expect(map(controls, (control) => [control.label, control.key])).toEqual([
      ['Resume', 'r'],
      ['Archive', 'a'],
      ['Keep', 'k'],
    ])
    expect(reviewDecisionForKey({ key: 'R' }, controls)).toBe('resume')
  })

  it('offers open, archive, mark as Collection and keep on a Stale List the viewer owns', () => {
    const controls = weeklyReviewCardDecisionControls('staleLists', { _id: 'team_1', ownerIds: [ME] }, ME)
    expect(map(controls, (control) => [control.label, control.key])).toEqual([
      ['Open', 'o'],
      ['Archive', 'a'],
      ['Mark as Collection', 'c'],
      ['Keep', 'k'],
    ])
    expect(reviewDecisionForKey({ key: 'c' }, controls)).toBe('markCollection')
  })

  it('labels keep, lower target and end on a missed Habit target', () => {
    const controls = weeklyReviewCardDecisionControls('missedHabitTargets', { _id: 'habit_1', target: 3 }, ME)
    expect(map(controls, (control) => [control.label, control.key])).toEqual([
      ['Keep', 'k'],
      ['Lower target', 'o'],
      ['End', 'e'],
    ])
    expect(reviewDecisionForKey({ key: 'e' }, controls)).toBe('end')
  })

  it('gives every card type its own keys, so o is Open on a Stale List and Lower target on a Habit', () => {
    const cards = [
      weeklyReviewCardDecisionControls('noDate', { _id: 'task_1', ownerId: ME, dueTime: 1 }, ME),
      weeklyReviewCardDecisionControls('staleLists', { _id: 'team_1', ownerIds: [ME] }, ME),
      weeklyReviewCardDecisionControls('missedHabitTargets', { _id: 'habit_1', target: 3 }, ME),
      weeklyReviewCardDecisionControls('pausedSeries', { _id: 'task_2' }, ME),
    ]
    for (const controls of cards) {
      expect(uniq(map(controls, 'key'))).toHaveLength(controls.length)
    }
    expect(reviewDecisionForKey({ key: 'o' }, cards[1]!)).toBe('open')
    expect(reviewDecisionForKey({ key: 'o' }, cards[2]!)).toBe('lowerTarget')
  })

  it('counts cards across sections', () => {
    expect(weeklyReviewCardCount({ noDate: { cards: [1, 2] }, pausedSeries: { cards: [3] } })).toBe(3)
    expect(weeklyReviewCardCount(undefined)).toBe(0)
  })
})

describe('reviewTimePatch', () => {
  const times = {
    startTheDay: { hour: 9, minute: 0 },
    closeOut: { hour: 17, minute: 0 },
    weeklyReview: { weekday: 5, hour: 17, minute: 0 },
  }

  it('saves a complete time that differs from the saved one', () => {
    expect(reviewTimePatch(times, 'startTheDay', '07:30')).toEqual({ startTheDay: { hour: 7, minute: 30 } })
  })

  it('keeps the weekday when the Weekly review time changes', () => {
    expect(reviewTimePatch(times, 'weeklyReview', '18:15')).toEqual({
      weeklyReview: { weekday: 5, hour: 18, minute: 15 },
    })
  })

  it('saves nothing for an incomplete or empty time', () => {
    expect(reviewTimePatch(times, 'closeOut', '')).toBeNull()
    expect(reviewTimePatch(times, 'closeOut', '1')).toBeNull()
    expect(reviewTimePatch(times, 'closeOut', '25:00')).toBeNull()
  })

  it('saves nothing when the time is unchanged', () => {
    expect(reviewTimePatch(times, 'closeOut', '17:00')).toBeNull()
    expect(reviewTimePatch(times, 'weeklyReview', '17:00')).toBeNull()
  })
})
