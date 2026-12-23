import { map } from 'lodash'
import { describe, expect, it } from 'vitest'
import { habitsToLink, habitThreadEntries, habitThreadPeriods } from '../habits-chrome'

const TZ = 'Africa/Tunis'
const localTime = (month: number, day: number, hour: number, minute = 0) =>
  Date.UTC(2026, month - 1, day, hour - 1, minute)

const link = (counting: boolean, linkedAt: number, title: string | null = 'Gym') => ({
  _id: 'link_1',
  linkedAt,
  counting,
  title,
})

describe('On a Task, the thread is the link and the checks that Task’s Complete wrote', () => {
  it('reads newest first: the counting Complete over the link it came through', () => {
    const entries = habitThreadEntries({
      host: 'task',
      timezone: TZ,
      links: [link(true, localTime(3, 2, 8))],
      checks: [
        { _id: 'check_1', habitId: 'gym', at: localTime(3, 3, 18), source: { kind: 'taskComplete' }, title: 'Gym' },
      ],
    })

    expect(map(entries, ({ kind, when, what, standing }) => ({ kind, when, what, standing }))).toEqual([
      { kind: 'check', when: 'Tue 3 Mar · 18:00', what: 'Complete · Gym', standing: 'Counts' },
      { kind: 'link', when: 'Mon 2 Mar · 08:00', what: 'Linked Gym', standing: 'Counts' },
    ])
  })

  it('says a new link does not count, and a reversed check stays without counting', () => {
    const entries = habitThreadEntries({
      host: 'task',
      timezone: TZ,
      links: [link(false, localTime(3, 2, 8))],
      checks: [
        {
          _id: 'check_1',
          habitId: 'gym',
          at: localTime(3, 2, 9),
          source: { kind: 'taskComplete' },
          reversedAt: localTime(3, 2, 10),
          title: 'Gym',
        },
      ],
    })

    expect(map(entries, 'standing')).toEqual(['Undone · does not count', 'Does not count'])
    expect(entries[0]).toMatchObject({ kind: 'check', counts: false })
  })
})

describe('On a Habit, the thread names each check’s source', () => {
  it('tells Done from Complete of the Task and from a check added to the period', () => {
    const entries = habitThreadEntries({
      host: 'habit',
      timezone: TZ,
      links: [link(true, localTime(3, 2, 7), 'Pack the gym bag')],
      checks: [
        { _id: 'a', habitId: 'gym', at: localTime(3, 2, 8), source: { kind: 'done' } },
        {
          _id: 'b',
          habitId: 'gym',
          at: localTime(3, 2, 9),
          source: { kind: 'taskComplete' },
          title: 'Pack the gym bag',
        },
        { _id: 'c', habitId: 'gym', at: localTime(3, 2, 10), source: { kind: 'addToPeriod' } },
      ],
    })

    expect(map(entries, 'what')).toEqual([
      'Added to period',
      'Complete of Pack the gym bag',
      'Done',
      'Linked Pack the gym bag',
    ])
  })

  it('places each link in the period it was made in, and an older link at the bottom of the oldest period', () => {
    const thisWeek = { startMs: localTime(3, 2, 0), endMs: localTime(3, 9, 0) - 1, count: 1 }
    const lastWeek = { startMs: localTime(2, 23, 0), endMs: localTime(3, 2, 0) - 1, count: 0 }
    const periods = habitThreadPeriods({
      timezone: TZ,
      periods: [
        { ...thisWeek, checks: [{ _id: 'a', habitId: 'gym', at: localTime(3, 3, 8), source: { kind: 'done' } }] },
        { ...lastWeek, checks: [] },
      ],
      links: [
        { _id: 'new', linkedAt: localTime(3, 2, 7), counting: true, title: 'Pack the gym bag' },
        { _id: 'old', linkedAt: localTime(1, 5, 7), counting: false, title: 'Stretch' },
      ],
    })

    expect(map(periods, (period) => map(period.entries, 'id'))).toEqual([['a', 'new'], ['old']])
  })
})

describe('Task edit offers the Habits it can still link', () => {
  it('leaves out archived Habits and the ones already linked', () => {
    const habits = [
      { _id: 'gym', phase: 'active' },
      { _id: 'run', phase: 'ended' },
      { _id: 'old', phase: 'archived' },
      { _id: 'read', phase: 'active' },
    ]

    expect(map(habitsToLink(habits, ['read']), '_id')).toEqual(['gym', 'run'])
  })
})
