/**
 * The opened Task: what the Task screen shows for a route id. The server's row wins when it has
 * one; the Device copy fills in offline or before the server answers; Pending writes paint on top.
 */
import { get, map } from 'lodash'
import { afterEach, describe, expect, it } from 'vitest'

import type { TaskLane } from '../index'
import { openTestDeviceCopy, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const inbox: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } }

let t: TestDeviceCopy
afterEach(() => t.close())

const scoped = () => t.copy.scope(who)
const opened = (taskId: string, live?: unknown) => scoped().watch({ type: 'task', taskId, live }).get()

const taskRow = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  _id: id,
  id,
  title,
  teamId: 'team_inbox',
  ownerId: 'user_a',
  status: 'active',
  createdAt: 1_600_000_000_000,
  ...extra,
})

const hydrate = (tasks: unknown[]) => {
  scoped().hydrate({ lane: inbox, loadedAt: t.clock.now(), tasks })
  t.clock.advance(1_000)
}

const openWith = (tasks: unknown[]) => {
  t = openTestDeviceCopy()
  hydrate(tasks)
}

describe('the opened Task', () => {
  it('opens a Task created offline from the Device copy before the server answers', () => {
    openWith([])
    const created = scoped().write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })
    const createId = created.ok ? created.id! : ''

    expect(opened(createId, undefined)).toMatchObject({ id: createId, title: 'Call mum' })
  })

  it('falls back to the Device copy when the server has no row', () => {
    openWith([taskRow('task_1', 'Buy milk')])

    expect(opened('task_1', null)).toMatchObject({ title: 'Buy milk' })
  })

  it('is empty when neither the server nor the Device copy has the Task', () => {
    openWith([])

    expect(opened('task_9', null)).toBe(null)
  })

  it("prefers the server's row over the Device copy", () => {
    openWith([taskRow('task_1', 'Buy milk')])

    expect(opened('task_1', taskRow('task_1', 'Buy oat milk'))).toMatchObject({ title: 'Buy oat milk' })
  })

  it('opens a Task the Device copy does not hold, such as a shared one, from the server row', () => {
    openWith([])

    expect(opened('task_shared', taskRow('task_shared', 'Shared errand'))).toMatchObject({ title: 'Shared errand' })
  })

  it("paints a Pending edit over the server's older row", () => {
    openWith([taskRow('task_1', 'Buy milk')])
    scoped().write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })

    expect(opened('task_1', taskRow('task_1', 'Buy milk'))).toMatchObject({ title: 'Buy oat milk' })
  })

  it("keeps a Refused edit on the server's row (ADR-0010)", async () => {
    openWith([taskRow('task_1', 'Buy milk')])
    scoped().write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })
    t.server.refuseNext('updateTask')
    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(opened('task_1', taskRow('task_1', 'Buy milk'))).toMatchObject({ title: 'Buy oat milk' })
  })

  it('paints a completed occurrence onto the Series without completing the Series', () => {
    const habit = taskRow('habit_1', 'Stretch', {
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', exceptionOccurrences: [] },
    })
    openWith([habit])
    scoped().write({ type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: 1_700_000_000_000 })

    const task = opened('habit_1', habit)
    expect(task).toMatchObject({ status: 'active' })
    expect(get(task, ['recurrence', 'exceptionOccurrences'])).toContain(1_700_000_000_000)
  })
})

describe('the opened Task on a Virtual card (ADR-0017)', () => {
  const recurrence = { rrule: 'FREQ=DAILY', timezone: 'UTC', rootTaskId: 'series_root' }
  const card = {
    _id: 'series_root::1700000000000',
    id: 'series_root::1700000000000',
    title: 'Stretch',
    teamId: 'team_inbox',
    status: 'active',
    recurrence: { ...recurrence, isActive: true },
  }
  const settledRoot = taskRow('series_root', 'Stretch', {
    status: 'archived',
    recurrence: { ...recurrence, isActive: false },
  })

  it('opens the Series head when the root row settled at a peel', () => {
    openWith([card, settledRoot])

    expect(opened('series_root::1700000000000', settledRoot)).toMatchObject({
      status: 'active',
      recurrence: { isActive: true },
    })
  })

  it('opens the Series head offline from the Device copy', () => {
    openWith([card])

    expect(opened('series_root::1700000000000', undefined)).toMatchObject({ status: 'active' })
  })

  it('keeps an active root row, which holds the true head dueTime', () => {
    openWith([card])
    const activeRoot = taskRow('series_root', 'Stretch', {
      dueTime: 1_600_000_000_000,
      recurrence: { ...recurrence, isActive: true },
    })

    expect(opened('series_root::1700000000000', activeRoot)).toEqual(activeRoot)
  })

  it('keeps the settled row when that row itself is opened', () => {
    openWith([card, settledRoot])

    expect(opened('series_root', settledRoot)).toEqual(settledRoot)
  })

  const SLOT = 1_700_086_400_000
  const head = taskRow('series_root', 'Stretch', { recurrence: { ...recurrence, isActive: true } })
  const refuseDrain = async (method: Parameters<TestDeviceCopy['server']['refuseNext']>[0]) => {
    t.server.refuseNext(method)
    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()
  }

  it('keeps a Pending occurrence complete, which a later save must not undo', () => {
    openWith([card])
    scoped().write({ type: 'completeTask', taskId: 'series_root', occurrenceDueTime: SLOT })

    expect(get(opened(`series_root::${SLOT}`, head), ['recurrence', 'exceptionOccurrences'])).toEqual([SLOT])
  })

  it('leaves a Refused occurrence complete out, so a later save cannot send it', async () => {
    openWith([card])
    scoped().write({ type: 'completeTask', taskId: 'series_root', occurrenceDueTime: SLOT })
    await refuseDrain('completeTask')

    expect(get(opened(`series_root::${SLOT}`, head), ['recurrence', 'exceptionOccurrences']) ?? []).toEqual([])
    expect(get(opened('series_root', head), ['recurrence', 'exceptionOccurrences']) ?? []).toEqual([])
  })

  const EARLIER = 1_699_000_000_000
  const cardWithException = {
    ...card,
    dueTime: 1_700_000_000_000,
    recurrence: { ...recurrence, isActive: true, exceptionOccurrences: [EARLIER] },
  }
  const completeCard = () =>
    scoped().write({ type: 'completeTask', taskId: card.id, occurrenceDueTime: 1_700_000_000_000 })

  it("completes a card of a Series whose root row settled at a peel, keeping the head's exceptions", () => {
    openWith([cardWithException, settledRoot])

    expect(completeCard().ok).toBe(true)

    expect(get(opened(card.id, settledRoot), ['recurrence', 'exceptionOccurrences'])).toEqual([
      EARLIER,
      1_700_000_000_000,
    ])
  })

  it('completes a card whose head the copy holds only as a Series head, and keeps that head whole', () => {
    openWith([cardWithException])

    expect(completeCard().ok).toBe(true)

    expect(opened(card.id, undefined)).toMatchObject({
      title: 'Stretch',
      status: 'active',
      recurrence: { exceptionOccurrences: [EARLIER, 1_700_000_000_000] },
    })
    const laneIds = map(scoped().watch({ type: 'tasks', lane: inbox }).get().tasks, 'id')
    expect(laneIds[0]).toBe('series_root::1700086400000')
    expect(laneIds).not.toContain(card.id)
    expect(opened('series_root', undefined)).toBeNull()
  })

  it('leaves a Refused edit off a Virtual card, whose head it would reshape', async () => {
    openWith([card])
    scoped().write({
      type: 'editTask',
      taskId: 'series_root',
      patch: { title: 'Refused', recurrence: { ...recurrence, isActive: false } },
      scope: 'following',
    })
    await refuseDrain('updateTask')

    expect(opened('series_root::1700000000000', head)).toEqual(head)
  })
})
