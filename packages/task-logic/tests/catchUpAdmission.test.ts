import { describe, expect, it } from 'vitest'
import { assign, cloneDeep, map } from 'lodash'
import {
  catchUpCard,
  catchUpDecisionWritesCheck,
  type CatchUpBounds,
  type CatchUpCard,
  type CatchUpHabitPhase,
  type CatchUpTaskCandidate,
  type CatchUpTaskLink,
} from '../catch-up-admission'

const START = 1_000
const NEXT = 2_000

const bounds: CatchUpBounds = { startOfToday: START, startOfTomorrow: NEXT }

const link = (habitPhase: CatchUpHabitPhase, counting: boolean, count = 0, target = 3): CatchUpTaskLink =>
  assign({}, { habitId: 'habit_gym', counting, habitPhase, habitName: 'Gym', count, target })

const task = (dueMs: number | null, taskLink: CatchUpTaskLink | null): CatchUpTaskCandidate =>
  assign({}, { kind: 'task' as const, taskId: 'task_bag', dueMs, link: taskLink })

const card = (bucket: CatchUpCard['bucket']): CatchUpCard =>
  assign({}, { kind: 'task' as const, taskId: 'task_bag', bucket })

describe('catchUpCard', () => {
  it('returns null for a habit, including a shortfall', () => {
    expect(catchUpCard(assign({}, { kind: 'habit' as const, count: 1, target: 3 }), bounds)).toBeNull()
    expect(catchUpCard(assign({}, { kind: 'habit' as const, count: 3, target: 3 }), bounds)).toBeNull()
  })

  it('returns null when the task has no due, and a link does not invent one', () => {
    expect(catchUpCard(task(null, null), bounds)).toBeNull()
    expect(catchUpCard(task(null, link('active', true, 0, 3)), bounds)).toBeNull()
  })

  it('returns the overdue card when the due is before today', () => {
    expect(catchUpCard(task(START - 1, null), bounds)).toEqual(card('overdue'))
  })

  it('returns the due today card when the due is inside today', () => {
    expect(catchUpCard(task(START, null), bounds)).toEqual(card('dueToday'))
    expect(catchUpCard(task(NEXT - 1, null), bounds)).toEqual(card('dueToday'))
  })

  it('returns null when the due is later than today', () => {
    expect(catchUpCard(task(NEXT, null), bounds)).toBeNull()
    expect(catchUpCard(task(NEXT, link('active', true)), bounds)).toBeNull()
  })

  it('returns the same task card for no link, a non-counting link, and an ended or archived habit', () => {
    const expected = card('dueToday')
    const candidates = [
      task(START, null),
      task(START, link('active', false)),
      task(START, link('active', true)),
      task(START, link('ended', true)),
      task(START, link('archived', true)),
    ]
    expect(map(candidates, (candidate) => catchUpCard(candidate, bounds))).toEqual([
      expected,
      expected,
      expected,
      expected,
      expected,
    ])
  })

  it('does not mutate the candidate', () => {
    const taskLink = link('active', true, 1, 3)
    const candidate = task(START, taskLink)
    const before = cloneDeep(candidate)
    catchUpCard(candidate, bounds)
    expect(candidate).toEqual(before)
    expect(candidate.link).toBe(taskLink)
  })
})

describe('catchUpDecisionWritesCheck', () => {
  it('is true only for done', () => {
    expect(catchUpDecisionWritesCheck('done')).toBe(true)
    expect(catchUpDecisionWritesCheck('do')).toBe(false)
    expect(catchUpDecisionWritesCheck('delay')).toBe(false)
    expect(catchUpDecisionWritesCheck('archive')).toBe(false)
  })
})
