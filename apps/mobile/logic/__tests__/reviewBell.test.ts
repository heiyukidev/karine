import { describe, expect, it } from 'vitest'
import { map } from 'lodash'
import { DateTime } from 'luxon'
import { DEFAULT_REVIEW_TIMES, type ReviewCompletion } from '@karine/types/catch-up'
import { reviewKindsInSeason } from '@karine/task-logic/review-season'
import {
  REVIEW_BELL_BADGE_CAP,
  buildReviewPickerRows,
  formatReviewBellBadge,
  initialReviewTab,
  parseReviewKindParam,
  resolveReviewBellCount,
  resolveReviewPickRoute,
  reviewBellA11y,
  reviewCardActions,
  reviewCompletionsOnLeave,
  reviewEmptyMessage,
  reviewErrorAlert,
  reviewPickerRowA11yLabel,
  reviewScreenTabs,
  weeklyReviewCardActions,
} from '@/logic/review'

const ORG = 'org_abc'
const TIMEZONE = 'Europe/Paris'
const ME = 'user_me'

/** 2026-10-30 is a Friday. */
const at = (hour: number, minute = 0) =>
  DateTime.fromObject({ year: 2026, month: 10, day: 30, hour, minute }, { zone: TIMEZONE }).toMillis()

const pickerAt = (nowMs: number, completions: ReviewCompletion[] = []) =>
  buildReviewPickerRows({
    counts: { startTheDay: 4, closeOut: 2, weeklyReview: 9 },
    inSeasonKinds: reviewKindsInSeason({ nowMs, timezone: TIMEZONE, reviewTimes: DEFAULT_REVIEW_TIMES, completions }),
  })

describe('Review picker rows', () => {
  it('lists all three kinds in the day order when nothing is in season', () => {
    const rows = pickerAt(at(8))
    expect(map(rows, 'kind')).toEqual(['startTheDay', 'closeOut', 'weeklyReview'])
    expect(map(rows, 'inSeason')).toEqual([false, false, false])
  })

  it('puts the in-season kind first and marks it', () => {
    const rows = pickerAt(at(10))
    expect(map(rows, 'kind')).toEqual(['startTheDay', 'closeOut', 'weeklyReview'])
    expect(rows[0]).toMatchObject({ kind: 'startTheDay', inSeason: true, count: 4 })
  })

  it('puts Close out first once its time passes, ahead of an unfinished Start the day', () => {
    const thursday = DateTime.fromMillis(at(17, 30), { zone: TIMEZONE }).minus({ days: 1 }).toMillis()
    const rows = pickerAt(thursday)
    expect(map(rows, 'kind')).toEqual(['closeOut', 'startTheDay', 'weeklyReview'])
    expect(map(rows, 'inSeason')).toEqual([true, true, false])
  })

  it('brings Weekly review into season on Friday at 17:00 and puts it first with its count', () => {
    const before = pickerAt(at(16, 59)).find((row) => row.kind === 'weeklyReview')
    expect(before).toEqual({ kind: 'weeklyReview', label: 'Weekly review', count: 9, inSeason: false })
    const rows = pickerAt(at(17, 30))
    expect(map(rows, 'kind')).toEqual(['weeklyReview', 'closeOut', 'startTheDay'])
    expect(rows[0]).toMatchObject({ kind: 'weeklyReview', inSeason: true, count: 9 })
    expect(reviewPickerRowA11yLabel(rows[0]!)).toBe('Weekly review, 9 cards, due now')
  })

  it('drops a kind out of season once its Review completion is recorded today', () => {
    const rows = pickerAt(at(17, 30), [
      { kind: 'closeOut', completedAt: at(17, 10) },
      { kind: 'weeklyReview', completedAt: at(17, 20) },
    ])
    expect(rows[0]).toMatchObject({ kind: 'startTheDay', inSeason: true })
    expect(rows[1]).toMatchObject({ kind: 'closeOut', inSeason: false })
    expect(rows[2]).toMatchObject({ kind: 'weeklyReview', inSeason: false })
  })

  it('follows the user Review times', () => {
    const rows = buildReviewPickerRows({
      counts: { startTheDay: 1, closeOut: 1 },
      inSeasonKinds: reviewKindsInSeason({
        nowMs: at(15),
        timezone: TIMEZONE,
        reviewTimes: { ...DEFAULT_REVIEW_TIMES, closeOut: { hour: 14, minute: 30 } },
        completions: [{ kind: 'startTheDay', completedAt: at(9, 5) }],
      }),
    })
    expect(rows[0]).toMatchObject({ kind: 'closeOut', inSeason: true })
  })

  it('reads a loading count as unknown', () => {
    const rows = buildReviewPickerRows({ counts: { startTheDay: undefined, closeOut: 3 }, inSeasonKinds: [] })
    expect(rows[0]).toMatchObject({ kind: 'startTheDay', count: null })
  })

  it('labels a row with its count and season for screen readers', () => {
    expect(reviewPickerRowA11yLabel(pickerAt(at(10))[0]!)).toBe('Start the day, 4 cards, due now')
  })
})

describe('Review bell badge', () => {
  it('is the in-season kind card count', () => {
    expect(resolveReviewBellCount(pickerAt(at(10)))).toBe(4)
    expect(resolveReviewBellCount(pickerAt(at(17, 30)))).toBe(9)
  })

  it('is empty when nothing is in season', () => {
    expect(resolveReviewBellCount(pickerAt(at(8)))).toBe(0)
  })

  it('clears once the in-season kind has its Review completion', () => {
    const completions = [
      { kind: 'startTheDay' as const, completedAt: at(9, 30) },
      { kind: 'closeOut' as const, completedAt: at(17, 15) },
      { kind: 'weeklyReview' as const, completedAt: at(17, 20) },
    ]
    expect(resolveReviewBellCount(pickerAt(at(17, 30), completions))).toBe(0)
  })

  it('formats the count with a 99+ cap', () => {
    expect(formatReviewBellBadge(0)).toBeNull()
    expect(map([1, 42, REVIEW_BELL_BADGE_CAP], formatReviewBellBadge)).toEqual(['1', '42', '99'])
    expect(formatReviewBellBadge(REVIEW_BELL_BADGE_CAP + 1)).toBe('99+')
  })

  it('marks the bell as the Review button', () => {
    expect(reviewBellA11y(null)).toEqual({ accessibilityRole: 'button', accessibilityLabel: 'Review' })
    expect(reviewBellA11y('3')).toEqual({ accessibilityRole: 'button', accessibilityLabel: 'Review, 3 cards' })
  })
})

describe('Review pick and tabs', () => {
  it('opens the Review on the picked kind', () => {
    const closeOut = pickerAt(at(18)).find((row) => row.kind === 'closeOut')!
    expect(resolveReviewPickRoute(ORG, closeOut)).toEqual({
      pathname: '/org/[orgId]/review',
      params: { orgId: ORG, kind: 'closeOut' },
    })
  })

  it('opens Weekly review from the picker, and nothing without an org', () => {
    const rows = pickerAt(at(18))
    expect(resolveReviewPickRoute(ORG, rows.find((row) => row.kind === 'weeklyReview')!)).toEqual({
      pathname: '/org/[orgId]/review',
      params: { orgId: ORG, kind: 'weeklyReview' },
    })
    expect(resolveReviewPickRoute('  ', rows[0]!)).toBeNull()
  })

  it('has a tab per kind and opens on the picked one', () => {
    expect(reviewScreenTabs()).toEqual(['startTheDay', 'closeOut', 'weeklyReview'])
    expect(initialReviewTab(parseReviewKindParam('closeOut'))).toBe('closeOut')
    expect(initialReviewTab(parseReviewKindParam(['closeOut']))).toBe('closeOut')
    expect(initialReviewTab(parseReviewKindParam('nope'))).toBe('startTheDay')
    expect(initialReviewTab(parseReviewKindParam('weeklyReview'))).toBe('weeklyReview')
  })
})

describe('Review card actions', () => {
  const task = { _id: 'task_1', ownerId: ME }

  it("labels each kind's offered decisions", () => {
    expect(map(reviewCardActions('closeOut', task, ME), 'label')).toEqual([
      'Tomorrow',
      'Pick date',
      'Keep',
      'Done',
      'Archive',
    ])
    expect(map(reviewCardActions('startTheDay', task, ME), 'label')).toEqual(['Today', 'Delay', 'Done', 'Archive'])
  })
})

describe('Review completion on leave', () => {
  /** Friday 2026-10-30, 18:00: every kind is in season by default. */
  const inSeason = { nowMs: at(18), timezone: TIMEZONE, reviewTimes: DEFAULT_REVIEW_TIMES, completions: [] }
  /** 10:00: only Start the day is in season. */
  const morning = { ...inSeason, nowMs: at(10) }

  it('records finished for an emptied kind and dismissed for one left with cards', () => {
    expect(
      reviewCompletionsOnLeave({
        openedKinds: ['closeOut', 'startTheDay'],
        remainingCounts: { startTheDay: 3, closeOut: 0 },
        emptiedKinds: [],
        season: inSeason,
      }),
    ).toEqual([
      { kind: 'startTheDay', outcome: 'dismissed' },
      { kind: 'closeOut', outcome: 'finished' },
    ])
  })

  it('records only the kinds opened, Weekly review included', () => {
    expect(
      reviewCompletionsOnLeave({
        openedKinds: ['closeOut', 'weeklyReview'],
        remainingCounts: { startTheDay: 3, closeOut: 1, weeklyReview: 0 },
        emptiedKinds: [],
        season: inSeason,
      }),
    ).toEqual([
      { kind: 'closeOut', outcome: 'dismissed' },
      { kind: 'weeklyReview', outcome: 'finished' },
    ])
  })

  it('records nothing for a kind peeked at before its time', () => {
    expect(
      reviewCompletionsOnLeave({
        openedKinds: ['startTheDay', 'closeOut', 'weeklyReview'],
        remainingCounts: { startTheDay: 2, closeOut: 4, weeklyReview: 0 },
        emptiedKinds: [],
        season: morning,
      }),
    ).toEqual([{ kind: 'startTheDay', outcome: 'dismissed' }])
  })

  it('records finished for a kind the user emptied here, even before its time', () => {
    expect(
      reviewCompletionsOnLeave({
        openedKinds: ['closeOut'],
        remainingCounts: { closeOut: 0 },
        emptiedKinds: ['closeOut'],
        season: morning,
      }),
    ).toEqual([{ kind: 'closeOut', outcome: 'finished' }])
  })

  it('records nothing for a kind already completed today, or before the season loads', () => {
    const completed = { ...inSeason, completions: [{ kind: 'closeOut' as const, completedAt: at(17, 30) }] }
    expect(
      reviewCompletionsOnLeave({
        openedKinds: ['closeOut'],
        remainingCounts: { closeOut: 2 },
        emptiedKinds: [],
        season: completed,
      }),
    ).toEqual([])
    expect(
      reviewCompletionsOnLeave({
        openedKinds: ['closeOut'],
        remainingCounts: { closeOut: 2 },
        emptiedKinds: [],
        season: undefined,
      }),
    ).toEqual([])
  })
})

describe('Weekly review card actions', () => {
  it("labels each section's offered decisions", () => {
    expect(map(weeklyReviewCardActions('noDate', { _id: 'task_1', ownerId: ME, dueTime: at(9) }, ME), 'label')).toEqual(
      ['Pick date', 'No date', 'Keep', 'Done', 'Archive'],
    )
    expect(map(weeklyReviewCardActions('staleLists', { _id: 'team_1', ownerIds: [ME] }, ME), 'label')).toEqual([
      'Open',
      'Archive',
      'Mark as Collection',
      'Keep',
    ])
    expect(map(weeklyReviewCardActions('pausedSeries', { _id: 'series_1', ownerId: ME }, ME), 'label')).toEqual([
      'Resume',
      'Archive',
      'Keep',
    ])
    expect(map(weeklyReviewCardActions('missedHabitTargets', { _id: 'habit_1', target: 3 }, ME), 'label')).toEqual([
      'Keep',
      'Lower target',
      'End',
    ])
  })

  it('names every section in the empty message', () => {
    expect(reviewEmptyMessage('weeklyReview')).toBe(
      'No Tasks without a date, stale Lists, missed Habit targets or Paused Series to review.',
    )
  })
})

describe('Review error display', () => {
  const alert = { title: 'Review', message: 'Could not save that. Try again.' }

  it('shows a write error once, as the inline text under the card', () => {
    expect(reviewErrorAlert({ inlineError: alert.message, alert })).toBeNull()
  })

  it('alerts a refusal that has no inline text', () => {
    expect(reviewErrorAlert({ inlineError: null, alert })).toEqual(alert)
  })

  it('shows nothing when there is no error', () => {
    expect(reviewErrorAlert({ inlineError: null, alert: null })).toBeNull()
  })
})
