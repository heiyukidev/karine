import { describe, expect, it } from 'vitest'
import {
  reviewCardDecisions,
  reviewCardFlags,
  weeklyReviewCardDecisions,
  weeklyReviewCardHeading,
} from '../review-card'

const ME = 'user_me'
const TEAMMATE = 'user_teammate'
const START = Date.UTC(2026, 0, 15)
const SLOT = Date.UTC(2026, 0, 15, 8)

const SHAPES = {
  plain: { _id: 'task_1' },
  seriesHead: { _id: 'series_1', recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC' } },
  seriesSlot: { _id: `series_1::${SLOT}`, recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC' } },
} as const

type Shape = keyof typeof SHAPES

const card = (shape: Shape, owner: string, hasStart: boolean) => ({
  ...SHAPES[shape],
  ownerId: owner,
  ...(hasStart ? { dueTime: START } : {}),
})

// kind, Owner?, shape, has start, offered decisions in button order
const TABLE: Array<[Parameters<typeof reviewCardDecisions>[0], boolean, Shape, boolean, string[]]> = [
  ['startTheDay', true, 'plain', true, ['today', 'delay', 'done', 'archive']],
  ['startTheDay', true, 'plain', false, ['today', 'delay', 'done', 'archive']],
  ['startTheDay', true, 'seriesHead', true, ['today', 'delay', 'done', 'archive']],
  ['startTheDay', true, 'seriesHead', false, ['today', 'delay', 'done', 'archive']],
  ['startTheDay', true, 'seriesSlot', true, ['today', 'delay', 'done', 'archive']],
  ['startTheDay', true, 'seriesSlot', false, ['today', 'delay', 'done', 'archive']],
  ['startTheDay', false, 'plain', true, ['today', 'delay', 'done']],
  ['startTheDay', false, 'plain', false, ['today', 'delay', 'done']],
  ['startTheDay', false, 'seriesHead', true, ['today', 'delay', 'done']],
  ['startTheDay', false, 'seriesHead', false, ['today', 'delay', 'done']],
  ['startTheDay', false, 'seriesSlot', true, ['today', 'delay', 'done']],
  ['startTheDay', false, 'seriesSlot', false, ['today', 'delay', 'done']],
  ['closeOut', true, 'plain', true, ['tomorrow', 'pickDate', 'keep', 'done', 'archive']],
  ['closeOut', true, 'plain', false, ['tomorrow', 'pickDate', 'keep', 'done', 'archive']],
  ['closeOut', true, 'seriesHead', true, ['done']],
  ['closeOut', true, 'seriesHead', false, ['done']],
  ['closeOut', true, 'seriesSlot', true, ['done', 'skip']],
  ['closeOut', true, 'seriesSlot', false, ['done', 'skip']],
  ['closeOut', false, 'plain', true, ['keep', 'done']],
  ['closeOut', false, 'plain', false, ['keep', 'done']],
  ['closeOut', false, 'seriesHead', true, ['done']],
  ['closeOut', false, 'seriesHead', false, ['done']],
  ['closeOut', false, 'seriesSlot', true, ['done']],
  ['closeOut', false, 'seriesSlot', false, ['done']],
  ['weeklyReview', true, 'plain', true, ['tomorrow', 'pickDate', 'clearDate', 'keep', 'done', 'archive']],
  ['weeklyReview', true, 'plain', false, ['tomorrow', 'pickDate', 'keep', 'done', 'archive']],
  ['weeklyReview', true, 'seriesHead', true, ['keep', 'done', 'archive']],
  ['weeklyReview', true, 'seriesHead', false, ['keep', 'done', 'archive']],
  ['weeklyReview', true, 'seriesSlot', true, ['keep', 'done', 'archive', 'skip']],
  ['weeklyReview', true, 'seriesSlot', false, ['keep', 'done', 'archive', 'skip']],
  ['weeklyReview', false, 'plain', true, ['keep', 'done']],
  ['weeklyReview', false, 'plain', false, ['keep', 'done']],
  ['weeklyReview', false, 'seriesHead', true, ['keep', 'done']],
  ['weeklyReview', false, 'seriesHead', false, ['keep', 'done']],
  ['weeklyReview', false, 'seriesSlot', true, ['keep', 'done']],
  ['weeklyReview', false, 'seriesSlot', false, ['keep', 'done']],
]

describe('reviewCardDecisions', () => {
  it.each(TABLE)('%s, Owner %s, %s card, has start %s → %j', (kind, isOwner, shape, hasStart, expected) => {
    expect(reviewCardDecisions(kind, card(shape, isOwner ? ME : TEAMMATE, hasStart), ME)).toEqual(expected)
  })

  it('reads an empty or missing viewer as not the Owner', () => {
    expect(reviewCardDecisions('closeOut', card('plain', ME, true), '')).toEqual(['keep', 'done'])
    expect(reviewCardDecisions('closeOut', card('plain', ME, true), undefined)).toEqual(['keep', 'done'])
    expect(reviewCardDecisions('closeOut', { _id: 'task_1', ownerId: '' }, '')).toEqual(['keep', 'done'])
  })

  it('reads a Series only from a slot id or a recurrence rrule', () => {
    expect(reviewCardFlags({ _id: 'task_1', recurrence: { rrule: '' } }, ME).isSeries).toBe(false)
    expect(reviewCardFlags({ _id: 'task_1', recurrence: { rrule: null } }, ME).isSeries).toBe(false)
    expect(reviewCardFlags({ _id: 'task_1', recurrence: null }, ME).isSeries).toBe(false)
    expect(reviewCardFlags({ _id: `task_1::${SLOT}` }, ME)).toMatchObject({ isSeries: true, isSeriesSlot: true })
  })
})

describe('weeklyReviewCardDecisions', () => {
  it.each([
    ['noDate', { _id: 'task_1', ownerId: ME }, ['pickDate', 'keep', 'done', 'archive']],
    ['noDate', { _id: 'task_1', ownerId: ME, dueTime: START }, ['pickDate', 'clearDate', 'keep', 'done', 'archive']],
    ['noDate', { _id: 'task_1', ownerId: TEAMMATE }, ['keep', 'done']],
    ['staleLists', { _id: 'team_1', ownerIds: [ME] }, ['open', 'archive', 'markCollection', 'keep']],
    ['staleLists', { _id: 'team_1', ownerIds: [TEAMMATE] }, ['open', 'keep']],
    ['missedHabitTargets', { _id: 'habit_1', target: 3 }, ['keep', 'lowerTarget', 'end']],
    ['missedHabitTargets', { _id: 'habit_1', target: 1 }, ['keep', 'end']],
    ['pausedSeries', { _id: 'series_1', ownerId: ME }, ['resume', 'archive', 'keep']],
  ] as const)('%s %j → %j', (section, facts, expected) => {
    expect(weeklyReviewCardDecisions(section, facts, ME)).toEqual(expected)
  })

  it('reads an empty viewer as no owner of a No date card or a Stale List', () => {
    expect(weeklyReviewCardDecisions('noDate', { _id: 'task_1', ownerId: '' }, '')).toEqual(['keep', 'done'])
    expect(weeklyReviewCardDecisions('staleLists', { _id: 'team_1', ownerIds: [ME] }, undefined)).toEqual([
      'open',
      'keep',
    ])
  })
})

describe('weeklyReviewCardHeading', () => {
  const now = Date.UTC(2026, 0, 30)
  const day = 24 * 60 * 60 * 1000

  it('titles a Task with its List, a Stale List with its quiet days, a Habit alone', () => {
    expect(weeklyReviewCardHeading('noDate', { title: 'Call mum', teamName: 'Home' }, now)).toEqual({
      title: 'Call mum',
      detail: 'Home',
    })
    expect(weeklyReviewCardHeading('noDate', { title: '' }, now)).toEqual({ title: 'Untitled task' })
    expect(weeklyReviewCardHeading('staleLists', { name: 'Garden', lastActivityAt: now - 15 * day }, now)).toEqual({
      title: 'Garden',
      detail: 'No activity for 15 days',
    })
    expect(weeklyReviewCardHeading('staleLists', { name: '' }, now)).toEqual({ title: 'Untitled List' })
    expect(weeklyReviewCardHeading('missedHabitTargets', { title: '' }, now)).toEqual({ title: 'Untitled Habit' })
  })
})
