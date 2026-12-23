import { map, range } from 'lodash'
import { describe, expect, it } from 'vitest'
import {
  admitWeeklyReviewCards,
  createWeeklyReviewSession,
  handleWeeklyReviewCard,
  skipWeeklyReviewSection,
  unhandleWeeklyReviewCard,
  weeklyReviewShouldFinish,
  weeklyReviewView,
  type WeeklyReviewSource,
} from '../weekly-review'

const cards = (prefix: string, from: number, to: number) => map(range(from, to), (n) => ({ _id: `${prefix}${n}` }))

const source = (
  noDate: { _id: string }[],
  pausedSeries: { _id: string }[] = [],
  staleLists: { _id: string }[] = [],
): WeeklyReviewSource => ({
  noDate: { cards: noDate },
  staleLists: { cards: staleLists },
  pausedSeries: { cards: pausedSeries },
})

describe('Weekly review session', () => {
  it('walks No date before Paused Series with progress per section', () => {
    const src = source(cards('n', 0, 2), cards('p', 0, 1))
    let session = admitWeeklyReviewCards(createWeeklyReviewSession(), src)

    let view = weeklyReviewView(session, src)
    expect(view.current?.section).toBe('noDate')
    expect(view.currentCard?._id).toBe('n0')
    expect([view.sectionIndex, view.sectionCount, view.progressLabel]).toEqual([1, 4, '1 of 2'])

    session = handleWeeklyReviewCard(session, 'n0')
    view = weeklyReviewView(session, src)
    expect([view.currentCard?._id, view.progressLabel]).toEqual(['n1', '2 of 2'])

    session = handleWeeklyReviewCard(session, 'n1')
    view = weeklyReviewView(session, src)
    expect(view.current?.section).toBe('pausedSeries')
    expect([view.sectionIndex, view.progressLabel]).toEqual([4, '1 of 1'])
    expect(view.sections[0]).toMatchObject({ total: 2, doneCount: 2, complete: true })

    session = handleWeeklyReviewCard(session, 'p0')
    view = weeklyReviewView(session, src)
    expect(view.finished).toBe(true)
    expect(weeklyReviewShouldFinish(view)).toBe(true)
  })

  it('walks Stale Lists after No date and before Paused Series, and skips it', () => {
    const src = source(cards('n', 0, 1), cards('p', 0, 1), cards('l', 0, 2))
    let session = admitWeeklyReviewCards(createWeeklyReviewSession(), src)
    session = handleWeeklyReviewCard(session, 'n0')

    let view = weeklyReviewView(session, src)
    expect(view.current?.section).toBe('staleLists')
    expect([view.currentCard?._id, view.sectionIndex, view.progressLabel]).toEqual(['l0', 2, '1 of 2'])

    session = skipWeeklyReviewSection(session, 'staleLists')
    view = weeklyReviewView(session, src)
    expect(view.current?.section).toBe('pausedSeries')
    expect(view.sections[1]).toMatchObject({ section: 'staleLists', skipped: true, complete: true })
  })

  it('admits at most 15 No date cards per session and does not refill as kept cards leave the source', () => {
    const first = source(cards('n', 0, 15))
    let session = admitWeeklyReviewCards(createWeeklyReviewSession(), first)
    session = handleWeeklyReviewCard(session, 'n0')

    const refilled = source(cards('n', 1, 16))
    session = admitWeeklyReviewCards(session, refilled)
    const view = weeklyReviewView(session, refilled)

    expect(view.current?.total).toBe(15)
    expect(view.progressLabel).toBe('2 of 15')
    expect(map(view.current?.remaining, '_id')).not.toContain('n15')
  })

  it('admits Paused Series without a cap and returns the same session when nothing is new', () => {
    const src = source([], cards('p', 0, 20))
    const session = admitWeeklyReviewCards(createWeeklyReviewSession(), src)

    expect(weeklyReviewView(session, src).current?.total).toBe(20)
    expect(admitWeeklyReviewCards(session, src)).toBe(session)
  })

  it('skips the rest of a section and goes on to the next', () => {
    const src = source(cards('n', 0, 3), cards('p', 0, 1))
    let session = admitWeeklyReviewCards(createWeeklyReviewSession(), src)
    session = skipWeeklyReviewSection(session, 'noDate')

    const view = weeklyReviewView(session, src)
    expect(view.current?.section).toBe('pausedSeries')
    expect(view.sections[0]).toMatchObject({ skipped: true, complete: true, total: 3, doneCount: 0 })
  })

  it('counts a card gone from the source as done and puts back a card whose write failed', () => {
    const src = source(cards('n', 0, 3))
    let session = admitWeeklyReviewCards(createWeeklyReviewSession(), src)
    session = handleWeeklyReviewCard(session, 'n0')
    session = unhandleWeeklyReviewCard(session, 'n0')
    expect(weeklyReviewView(session, src).currentCard?._id).toBe('n0')

    const later = source([{ _id: 'n0' }, { _id: 'n2' }])
    const view = weeklyReviewView(session, later)
    expect(map(view.current?.remaining, '_id')).toEqual(['n0', 'n2'])
    expect(view.progressLabel).toBe('2 of 3')
  })

  it('walks Missed Habit targets after Stale Lists and before Paused Series, and skips it', () => {
    const src: WeeklyReviewSource = {
      noDate: { cards: cards('n', 0, 1) },
      missedHabitTargets: { cards: cards('h', 0, 2) },
      pausedSeries: { cards: cards('p', 0, 1) },
    }
    let session = admitWeeklyReviewCards(createWeeklyReviewSession(), src)
    session = handleWeeklyReviewCard(session, 'n0')

    let view = weeklyReviewView(session, src)
    expect(view.current?.section).toBe('missedHabitTargets')
    expect([view.sectionIndex, view.currentCard?._id, view.progressLabel]).toEqual([3, 'h0', '1 of 2'])

    session = skipWeeklyReviewSection(session, 'missedHabitTargets')
    view = weeklyReviewView(session, src)
    expect(view.current?.section).toBe('pausedSeries')
    expect(view.sections[2]).toMatchObject({ section: 'missedHabitTargets', skipped: true, complete: true })
  })

  it('does not finish an empty review', () => {
    const src = source([])
    const view = weeklyReviewView(admitWeeklyReviewCards(createWeeklyReviewSession(), src), src)
    expect(view.finished).toBe(true)
    expect(view.hasCards).toBe(false)
    expect(weeklyReviewShouldFinish(view)).toBe(false)
  })
})
