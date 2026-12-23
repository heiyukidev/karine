import { describe, expect, it } from 'vitest'
import { DateTime } from 'luxon'
import { NEXT_UP_STARTS_SOON_MS, pickNextUp, type NextUpList, type NextUpTask } from '../next-up'

const TZ = 'Europe/Paris'
const ME = 'user-me'
const at = (iso: string) => DateTime.fromISO(iso, { zone: TZ }).toMillis()
const NOW = at('2026-10-31T11:00')

const LISTS: NextUpList[] = [
  { _id: 'inbox', isDeletable: false },
  { _id: 'work', kind: 'tasks', isDeletable: true },
  { _id: 'movies', kind: 'collection', isDeletable: true },
]

const task = (id: string, extra: Partial<NextUpTask> = {}): NextUpTask => ({
  _id: id,
  title: id,
  status: 'active',
  ownerId: ME,
  teamId: 'work',
  priority: 'Neutral',
  createdAt: at('2026-10-01T09:00'),
  ...extra,
})

const pick = (tasks: NextUpTask[], nowMs = NOW) => pickNextUp({ tasks, lists: LISTS, userId: ME, nowMs, timezone: TZ })

describe('pickNextUp tiers', () => {
  it('ranks a time-specific start within 2 hours above Late', () => {
    const result = pick([
      task('late', { dueTime: at('2026-10-29T00:00'), priority: 'High' }),
      task('soon', { dueTime: at('2026-10-31T12:30') }),
    ])
    expect(result).toEqual({
      task: expect.objectContaining({ _id: 'soon' }),
      tier: 'startsSoon',
      reason: 'starts 12:30',
    })
  })

  it('leaves a time-specific start exactly 2 hours away out of the soon tier', () => {
    const result = pick([task('edge', { dueTime: NOW + NEXT_UP_STARTS_SOON_MS })])
    expect(result).toMatchObject({ tier: 'today', reason: 'starts 13:00' })
  })

  it('counts a start just after midnight tomorrow as soon when it is within 2 hours', () => {
    const lateEvening = at('2026-10-31T23:30')
    const result = pick([task('midnight', { dueTime: at('2026-11-01T00:30') })], lateEvening)
    expect(result).toMatchObject({ tier: 'startsSoon', reason: 'starts 00:30' })
  })

  it('ranks Late above starting today, with the shared Late label', () => {
    const result = pick([
      task('today', { dueTime: at('2026-10-31T00:00'), priority: 'High' }),
      task('late', { dueTime: at('2026-10-29T00:00') }),
    ])
    expect(result).toMatchObject({ task: { _id: 'late' }, tier: 'late', reason: 'Late 2d' })
  })

  it('does not call a time-specific start earlier today Late', () => {
    const result = pick([task('morning', { dueTime: at('2026-10-31T08:15') })])
    expect(result).toMatchObject({ tier: 'today', reason: 'started 08:15' })
  })

  it('puts a time-specific start today before a day-level start today', () => {
    const result = pick([
      task('day', { dueTime: at('2026-10-31T00:00'), priority: 'High' }),
      task('evening', { dueTime: at('2026-10-31T19:00') }),
    ])
    expect(result).toMatchObject({ task: { _id: 'evening' }, tier: 'today', reason: 'starts 19:00' })
  })

  it('labels a day-level start today as today', () => {
    expect(pick([task('day', { dueTime: at('2026-10-31T00:00') })])).toMatchObject({ tier: 'today', reason: 'today' })
  })

  it('ranks starting today above a Task with no start', () => {
    const result = pick([task('none', { priority: 'High' }), task('day', { dueTime: at('2026-10-31T00:00') })])
    expect(result).toMatchObject({ task: { _id: 'day' } })
  })

  it('falls back to priority High to Low for Tasks with no start, with no reason', () => {
    const result = pick([
      task('neutral'),
      task('low', { priority: 'Low' }),
      task('high', { priority: 'High' }),
      task('medium', { priority: 'Medium' }),
    ])
    expect(result).toEqual({ task: expect.objectContaining({ _id: 'high' }), tier: 'open', reason: '' })
  })

  it('falls back to the oldest Task when priority ties', () => {
    const result = pick([
      task('newer', { createdAt: at('2026-10-20T09:00') }),
      task('older', { createdAt: at('2026-09-01T09:00') }),
    ])
    expect(result).toMatchObject({ task: { _id: 'older' } })
  })

  it('leaves out a Task whose start is on a later day', () => {
    expect(pick([task('tomorrow', { dueTime: at('2026-11-01T00:00'), priority: 'High' })])).toBeNull()
  })
})

describe('pickNextUp ties inside a tier', () => {
  it('takes the soonest of two starts within 2 hours', () => {
    const result = pick([
      task('later', { dueTime: at('2026-10-31T12:45'), priority: 'High' }),
      task('sooner', { dueTime: at('2026-10-31T11:30') }),
    ])
    expect(result).toMatchObject({ task: { _id: 'sooner' } })
  })

  it('breaks a Late tie on priority, then the oldest Task', () => {
    expect(
      pick([
        task('lateLow', { dueTime: at('2026-10-20T00:00'), priority: 'Low' }),
        task('lateHigh', { dueTime: at('2026-10-30T00:00'), priority: 'High' }),
      ]),
    ).toMatchObject({ task: { _id: 'lateHigh' }, reason: 'Late 1d' })

    expect(
      pick([
        task('newer', { dueTime: at('2026-10-30T00:00'), createdAt: at('2026-10-15T09:00') }),
        task('older', { dueTime: at('2026-10-30T00:00'), createdAt: at('2026-10-02T09:00') }),
      ]),
    ).toMatchObject({ task: { _id: 'older' } })
  })

  it('breaks a day-level today tie on priority', () => {
    const result = pick([
      task('a', { dueTime: at('2026-10-31T00:00'), priority: 'Low' }),
      task('b', { dueTime: at('2026-10-31T00:00'), priority: 'Medium' }),
    ])
    expect(result).toMatchObject({ task: { _id: 'b' } })
  })
})

describe('pickNextUp candidates', () => {
  it('leaves out Tasks on a Collection List', () => {
    const result = pick([
      task('movie', { teamId: 'movies', dueTime: at('2026-10-31T11:30'), priority: 'High' }),
      task('work'),
    ])
    expect(result).toMatchObject({ task: { _id: 'work' } })
  })

  it('returns null when only Collection Tasks remain', () => {
    expect(pick([task('movie', { teamId: 'movies' })])).toBeNull()
  })

  it('keeps Inbox Tasks even if a collection kind is stored on the Inbox', () => {
    const lists: NextUpList[] = [{ id: 'inbox', isDeletable: false, kind: 'collection' }]
    const result = pickNextUp({ tasks: [task('a', { teamId: 'inbox' })], lists, userId: ME, nowMs: NOW, timezone: TZ })
    expect(result).toMatchObject({ task: { _id: 'a' } })
  })

  it('leaves out completed and archived Tasks', () => {
    expect(pick([task('done', { status: 'completed' }), task('gone', { status: 'archived' })])).toBeNull()
  })

  it("leaves out a teammate's Task on a shared List", () => {
    expect(pick([task('theirs', { ownerId: 'someone-else', priority: 'High' })])).toBeNull()
  })

  it('returns null with no user or no Tasks', () => {
    expect(pickNextUp({ tasks: [task('a')], lists: LISTS, userId: undefined, nowMs: NOW, timezone: TZ })).toBeNull()
    expect(pick([])).toBeNull()
  })

  it('advances to the next pick once the first is completed', () => {
    const tasks = [task('first', { priority: 'High' }), task('second')]
    expect(pick(tasks)).toMatchObject({ task: { _id: 'first' } })
    tasks[0] = { ...tasks[0]!, status: 'completed' }
    expect(pick(tasks)).toMatchObject({ task: { _id: 'second' } })
  })
})
