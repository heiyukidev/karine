/**
 * A Review decision (Catch Up) paints the Device copy at once, reaches the server in the order it
 * was made, and undoes itself on the Device copy when the server refuses it (ADR-0010).
 */
import { map } from 'lodash'
import { afterEach, describe, expect, it } from 'vitest'

import type { TaskLane, WriteIntent } from '../index'
import { openTestDeviceCopy, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const inbox: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } }
const dueTime = 1_600_000_000_000

let t: TestDeviceCopy
afterEach(() => t.close())

const scoped = () => t.copy.scope(who)
const opened = (taskId: string) => scoped().watch({ type: 'task', taskId }).get()

const openLoaded = (nowMs?: number) => {
  t = openTestDeviceCopy()
  if (nowMs !== undefined) t.clock.set(nowMs)
  scoped().hydrate({
    lane: inbox,
    loadedAt: t.clock.now(),
    tasks: [
      {
        _id: 'task_1',
        id: 'task_1',
        title: 'Overdue',
        teamId: 'team_inbox',
        ownerId: 'user_a',
        status: 'active',
        dueTime,
      },
    ],
  })
  t.clock.advance(1_000)
}

const write = (intent: Omit<Extract<WriteIntent, { type: 'catchUp' }>, 'type' | 'taskId' | 'timezone'>) => {
  const result = scoped().write({ type: 'catchUp', taskId: 'task_1', timezone: 'UTC', ...intent })
  t.clock.advance(1_000)
  return result
}

const goOnline = async () => {
  t.copy.hold(who.userId)
  t.server.setOnline(true)
  await t.copy.whenIdle()
}

describe('a Review decision', () => {
  it('Delay leaves the Task as it was and sends the decision', async () => {
    openLoaded()

    expect(write({ decision: 'delay' })).toEqual({ ok: true })
    expect(opened('task_1')).toMatchObject({ status: 'active', dueTime })

    await goOnline()
    expect(t.server.callsTo('applyCatchUp')).toEqual([expect.objectContaining({ taskId: 'task_1', decision: 'delay' })])
  })

  it('a decision with no kind reaches the server as Start the day', async () => {
    openLoaded()
    write({ decision: 'done' })

    await goOnline()

    expect(t.server.callsTo('applyCatchUp')).toEqual([expect.objectContaining({ kind: 'startTheDay' })])
  })

  it('two decisions on one Task both reach the server, in order', async () => {
    openLoaded()
    write({ decision: 'do', startOfTodayMs: 1_700_000_000_000 })
    write({ decision: 'keep', kind: 'closeOut' })

    await goOnline()

    expect(map(t.server.callsTo('applyCatchUp'), 'decision')).toEqual(['do', 'keep'])
  })

  it('Close out tomorrow moves the start to tomorrow keeping its clock, and sends its kind', async () => {
    openLoaded(Date.UTC(2026, 9, 30, 18, 0))

    expect(write({ decision: 'tomorrow', kind: 'closeOut' })).toEqual({ ok: true })
    expect(opened('task_1')?.dueTime).toBe(Date.UTC(2026, 9, 31, 12, 26, 40))

    await goOnline()
    expect(t.server.callsTo('applyCatchUp')).toEqual([
      expect.objectContaining({ decision: 'tomorrow', kind: 'closeOut' }),
    ])
  })

  it('a Close out pick date sends its kind and day', async () => {
    openLoaded()

    expect(write({ decision: 'pickDate', kind: 'closeOut', date: '2026-11-20' })).toEqual({ ok: true })

    await goOnline()
    expect(t.server.callsTo('applyCatchUp')).toEqual([
      expect.objectContaining({ decision: 'pickDate', kind: 'closeOut', date: '2026-11-20' }),
    ])
  })

  it('a pick date without a day is refused up front and sends nothing', async () => {
    openLoaded()

    expect(write({ decision: 'pickDate', kind: 'closeOut' })).toEqual({ ok: false, reason: 'forbidden' })

    await goOnline()
    expect(t.server.calls).toEqual([])
  })
})

describe('a Refused Review decision', () => {
  it.each([
    ['done', undefined],
    ['tomorrow', 'closeOut'],
  ] as const)('%s undoes itself on the Device copy and lands in the refusal feed', async (decision, kind) => {
    openLoaded(Date.UTC(2026, 9, 30, 18, 0))
    write({ decision, kind })
    expect(opened('task_1')).not.toMatchObject({ status: 'active', dueTime })
    t.server.refuseNext('applyCatchUp')

    await goOnline()

    expect(opened('task_1')).toMatchObject({ status: 'active', dueTime })
    expect(scoped().refusals.list()).toEqual([
      expect.objectContaining({
        targetKind: 'task',
        targetId: 'task_1',
        intent: expect.objectContaining({ type: 'catchUp', taskId: 'task_1', decision }),
      }),
    ])
  })
})
