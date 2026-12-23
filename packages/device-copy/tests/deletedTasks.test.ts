/**
 * A Task deleted offline leaves every lane and the opened Task at once, before the drain sends the
 * delete (ADR-0012). A Series goes the way the server deletes it: a slot takes only its card, and
 * any other delete on a Series takes the head, its cards and its members. A refused delete brings
 * it all back with a didn't-save mark (ADR-0010), and an accepted one stays gone until the next load.
 */
import { filter, find, get, map } from 'lodash'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { TaskLane, WriteIntent } from '../index'
import { openTestDeviceCopy, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const inbox: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } }
const today: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', status: 'active' } }
const completed: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', status: 'completed' } }

const day = 86_400_000
const habitDue = 1_699_952_400_000
const nextSlot = habitDue + day
const laterSlot = habitDue + 2 * day
const cardId = (slot: number) => `habit_1::${slot}`

let t: TestDeviceCopy
afterEach(() => t.close())

const scoped = () => t.copy.scope(who)
const laneIds = (lane: TaskLane = inbox) => map(scoped().watch({ type: 'tasks', lane }).get().tasks, 'id')
const opened = (taskId: string) => scoped().watch({ type: 'task', taskId }).get()
const didNotSave = (targetId: string) => scoped().watch({ type: 'didNotSave', targetId }).get()
const outbox = () => t.sql.getAllSync<{ id: string }>('SELECT id FROM pending_writes', [])
const settled = () => t.sql.getAllSync<{ id: string }>('SELECT id FROM settled_card_writes', [])

const taskRow = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  _id: id,
  id,
  title,
  teamId: 'team_inbox',
  ownerId: 'user_a',
  status: 'active',
  priority: 'Neutral',
  createdAt: 1_600_000_000_000,
  ...extra,
})

const habit = taskRow('habit_1', 'Stretch', {
  taskType: 'habit',
  dueTime: habitDue,
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
})

/** A settled member of the Series, as the Completed lane loads it. */
const doneOccurrence = taskRow('occurrence_0', 'Stretch', {
  taskType: 'habit',
  status: 'completed',
  completedAt: habitDue - day,
  dueTime: habitDue - day,
  originalOccurrenceDueTime: habitDue - day,
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, rootTaskId: 'habit_1' },
})

const hydrateFromServer = () => {
  scoped().hydrate({ lane: inbox, loadedAt: t.clock.now(), tasks: t.server.tasks() })
  t.clock.advance(1_000)
}

/** A phone that loaded a plain Task and a Habit Series with one settled member, then went offline. */
const openLoaded = (head: Record<string, unknown> = habit) => {
  t = openTestDeviceCopy()
  t.server.seedTask(taskRow('task_1', 'Buy milk'))
  t.server.seedTask(taskRow('task_2', 'Call mum'))
  t.server.seedTask(head as ReturnType<typeof taskRow>)
  t.server.seedTask(doneOccurrence)
  hydrateFromServer()
}

const write = (intent: WriteIntent) => {
  const result = scoped().write(intent)
  t.clock.advance(1_000)
  return result
}

const goOnline = async () => {
  t.copy.hold(who.userId)
  t.server.setOnline(true)
  await t.copy.whenIdle()
}

const seriesIds = (ids: string[]) =>
  filter(ids, (id) => id === 'habit_1' || id.startsWith('habit_1::') || id === 'occurrence_0')

describe('a plain Task deleted offline', () => {
  it('leaves every lane and the opened Task before the drain sends the delete', () => {
    openLoaded()

    expect(write({ type: 'deleteTask', taskId: 'task_1' })).toEqual({ ok: true })

    expect(laneIds()).not.toContain('task_1')
    expect(laneIds(today)).not.toContain('task_1')
    expect(laneIds()).toContain('task_2')
    expect(opened('task_1')).toBeNull()
    expect(
      scoped()
        .watch({ type: 'task', taskId: 'task_1', live: taskRow('task_1', 'Buy milk') })
        .get(),
    ).toBeNull()
    expect(didNotSave('task_1')).toBe(false)
    expect(t.server.calls).toEqual([])
  })

  it('stays gone once the server accepts the delete, before the next load', async () => {
    openLoaded()
    write({ type: 'deleteTask', taskId: 'task_1' })

    await goOnline()

    expect(t.server.callsTo('deleteTask')).toEqual([{ taskId: 'task_1' }])
    expect(outbox()).toEqual([])
    expect(laneIds()).not.toContain('task_1')
    expect(opened('task_1')).toBeNull()
    hydrateFromServer()
    expect(laneIds()).not.toContain('task_1')
  })

  it("comes back with a didn't-save mark when the server refuses the delete", async () => {
    openLoaded()
    write({ type: 'deleteTask', taskId: 'task_1' })
    t.server.refuseNext('deleteTask')

    await goOnline()

    expect(laneIds()).toContain('task_1')
    expect(opened('task_1')).toMatchObject({ id: 'task_1', title: 'Buy milk', status: 'active' })
    expect(didNotSave('task_1')).toBe(true)
    expect(map(scoped().refusals.list(), 'intent')).toEqual([{ type: 'deleteTask', taskId: 'task_1' }])
  })

  it('is gone at once when it was an unsent capture, and nothing is sent', async () => {
    openLoaded()
    const created = write({ type: 'createTask', create: { title: 'Water plants', teamId: 'team_inbox' } })
    const createId = created.ok ? created.id! : ''
    expect(laneIds()).toContain(createId)

    write({ type: 'deleteTask', taskId: createId })

    expect(laneIds()).not.toContain(createId)
    expect(opened(createId)).toBeNull()
    await goOnline()
    expect(t.server.calls).toEqual([])
    expect(laneIds()).not.toContain(createId)
  })
})

describe('a Series deleted offline', () => {
  it('takes the head, its cards and its members off every lane', () => {
    openLoaded()
    expect(laneIds()).toContain(cardId(nextSlot))
    expect(laneIds(completed)).toContain('occurrence_0')

    write({ type: 'deleteTask', taskId: 'habit_1' })

    expect(seriesIds(laneIds())).toEqual([])
    expect(seriesIds(laneIds(today))).toEqual([])
    expect(seriesIds(laneIds(completed))).toEqual([])
    expect(laneIds()).toContain('task_1')
    expect(opened('habit_1')).toBeNull()
    expect(opened('occurrence_0')).toBeNull()
    expect(opened(cardId(nextSlot))).toBeNull()
  })

  it('takes the whole Series when the delete is made from one of its members', async () => {
    openLoaded()

    write({ type: 'deleteTask', taskId: 'occurrence_0' })

    expect(seriesIds(laneIds())).toEqual([])
    expect(opened('habit_1')).toBeNull()
    await goOnline()
    expect(t.server.callsTo('deleteTask')).toEqual([{ taskId: 'occurrence_0' }])
    expect(seriesIds(laneIds())).toEqual([])
  })

  it('takes the whole Series when a slot is deleted on an ended one, as the server does', () => {
    openLoaded(
      taskRow('habit_1', 'Stretch', {
        taskType: 'habit',
        dueTime: habitDue,
        recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
      }),
    )
    expect(laneIds()).toContain('habit_1')

    write({ type: 'deleteTask', taskId: 'habit_1', occurrenceDueTime: nextSlot })

    expect(seriesIds(laneIds())).toEqual([])
  })

  it('stays gone once the server accepts the delete, and lets go of accepted card edits', async () => {
    openLoaded()
    write({ type: 'editTask', taskId: cardId(nextSlot), scope: 'thisOccurrence', patch: { title: 'Stretch twice' } })
    // The server materializes the occurrence on this update. The fake accepts once it holds a row there.
    t.server.seedTask(taskRow(cardId(nextSlot), 'Stretch'))
    await goOnline()
    expect(settled()).toHaveLength(1)
    t.server.setOnline(false)

    write({ type: 'deleteTask', taskId: 'habit_1' })
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(outbox()).toEqual([])
    expect(seriesIds(laneIds())).toEqual([])
    expect(seriesIds(laneIds(completed))).toEqual([])
    expect(settled()).toEqual([])
  })

  it("comes back whole with a didn't-save mark when the server refuses the delete", async () => {
    openLoaded()
    const before = laneIds()
    write({ type: 'deleteTask', taskId: 'habit_1' })
    t.server.refuseNext('deleteTask')

    await goOnline()

    expect(laneIds()).toEqual(before)
    expect(laneIds(completed)).toContain('occurrence_0')
    expect(opened('habit_1')).toMatchObject({ id: 'habit_1', recurrence: { isActive: true } })
    expect(didNotSave('habit_1')).toBe(true)
  })
})

describe('a Virtual card deleted offline', () => {
  const deleteCard = () => write({ type: 'deleteTask', taskId: 'habit_1', occurrenceDueTime: nextSlot })

  it('takes only that card off the lane, and the Series stays', () => {
    openLoaded()

    expect(deleteCard()).toEqual({ ok: true })

    expect(laneIds()).not.toContain(cardId(nextSlot))
    expect(laneIds()).toContain(cardId(laterSlot))
    expect(laneIds(completed)).toContain('occurrence_0')
    expect(get(opened('habit_1'), ['recurrence', 'exceptionOccurrences'])).toEqual([nextSlot])
    expect(get(opened('habit_1'), ['recurrence', 'isActive'])).toBe(true)
  })

  it('keeps the card off when another slot is completed after it', () => {
    openLoaded()
    deleteCard()

    write({ type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: laterSlot })

    expect(laneIds(today)).not.toContain(cardId(nextSlot))
    expect(laneIds(today)).not.toContain(cardId(laterSlot))
    expect(get(opened('habit_1'), ['recurrence', 'exceptionOccurrences'])).toEqual([nextSlot, laterSlot])
  })

  it('sends the slot, and the card stays off once the server accepts it', async () => {
    openLoaded()
    deleteCard()

    await goOnline()

    expect(t.server.callsTo('deleteTask')).toEqual([{ taskId: 'habit_1', occurrenceDueTime: nextSlot }])
    expect(outbox()).toEqual([])
    expect(laneIds()).not.toContain(cardId(nextSlot))
    expect(laneIds()).toContain(cardId(laterSlot))
    hydrateFromServer()
    expect(laneIds()).not.toContain(cardId(nextSlot))
    expect(laneIds()).toContain(cardId(laterSlot))
  })

  it('keeps the Series head on the lane and openable once the server accepts the card delete', async () => {
    openLoaded()
    deleteCard()

    await goOnline()

    expect(laneIds()).toContain('habit_1')
    expect(laneIds(today)).toContain('habit_1')
    expect(opened('habit_1')).toMatchObject({ _id: 'habit_1' })
    expect(laneIds()).not.toContain(cardId(nextSlot))
  })

  it('brings the card back when the server refuses the delete', async () => {
    openLoaded()
    deleteCard()
    t.server.refuseNext('deleteTask')

    await goOnline()

    expect(laneIds()).toContain(cardId(nextSlot))
    expect(get(opened('habit_1'), ['recurrence', 'exceptionOccurrences']) ?? []).toEqual([])
  })
})

describe('two Virtual cards of one Series written offline', () => {
  const deleteTomorrow = () => write({ type: 'deleteTask', taskId: 'habit_1', occurrenceDueTime: nextSlot })
  const completeToday = () => write({ type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: habitDue })
  const exceptionsOnServer = () =>
    get(
      find(t.server.tasks(), (task) => task._id === 'habit_1'),
      ['recurrence', 'exceptionOccurrences'],
    )

  it.each([
    ['a card deleted, then another completed', [deleteTomorrow, completeToday]],
    ['a card completed, then another deleted', [completeToday, deleteTomorrow]],
  ])('%s: the drain sends both, and the deleted card stays off', async (_name, writes) => {
    openLoaded()
    for (const each of writes) each()

    await goOnline()

    expect(t.server.callsTo('deleteTask')).toEqual([{ taskId: 'habit_1', occurrenceDueTime: nextSlot }])
    expect(t.server.callsTo('completeTask')).toEqual([{ taskId: 'habit_1', occurrenceDueTime: habitDue }])
    expect(outbox()).toEqual([])
    expect(scoped().refusals.list()).toEqual([])
    expect(exceptionsOnServer()).toContain(nextSlot)
    expect(laneIds()).not.toContain(cardId(nextSlot))
    expect(laneIds()).toContain(cardId(laterSlot))
  })
})

describe('a plain Task written again after its delete', () => {
  it.each([
    ['an edit', { type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } } as WriteIntent],
    ['an unarchive', { type: 'unarchiveTask', taskId: 'task_1' } as WriteIntent],
  ])('stays on the lane after %s, offline and once the drain sends it', async (_name, later) => {
    openLoaded()
    write({ type: 'deleteTask', taskId: 'task_1' })
    write(later)

    expect(laneIds()).toContain('task_1')
    expect(opened('task_1')).toMatchObject({ id: 'task_1' })

    await goOnline()

    expect(t.server.callsTo('deleteTask')).toEqual([])
    expect(find(t.server.tasks(), (task) => task._id === 'task_1')).toBeDefined()
    expect(laneIds()).toContain('task_1')
    hydrateFromServer()
    expect(laneIds()).toContain('task_1')
  })

  it('shows the later edit while offline', () => {
    openLoaded()
    write({ type: 'deleteTask', taskId: 'task_1' })
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })

    expect(opened('task_1')).toMatchObject({ id: 'task_1', title: 'Buy oat milk' })
  })

  it('stays off the lane when the delete comes after the edit, offline and once the drain sends it', async () => {
    openLoaded()
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })
    write({ type: 'deleteTask', taskId: 'task_1' })

    expect(laneIds()).not.toContain('task_1')
    expect(opened('task_1')).toBeNull()

    await goOnline()

    expect(t.server.callsTo('updateTask')).toEqual([])
    expect(t.server.callsTo('deleteTask')).toEqual([{ taskId: 'task_1' }])
    expect(laneIds()).not.toContain('task_1')
    hydrateFromServer()
    expect(laneIds()).not.toContain('task_1')
  })
})

describe('a Series cut from one card on, offline', () => {
  /** A later occurrence the server already holds as its own row. */
  const laterMember = taskRow('occurrence_2', 'Stretch', {
    taskType: 'habit',
    dueTime: laterSlot,
    originalOccurrenceDueTime: laterSlot,
    recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, rootTaskId: 'habit_1' },
  })
  const openWithLaterMember = () => {
    t = openTestDeviceCopy()
    t.server.seedTask(taskRow('task_1', 'Buy milk'))
    t.server.seedTask(habit)
    t.server.seedTask(doneOccurrence)
    t.server.seedTask(laterMember)
    hydrateFromServer()
  }
  const cutFromTomorrow = () =>
    write({ type: 'deleteTask', taskId: 'habit_1', occurrenceDueTime: nextSlot, deleteAllNext: true })
  const cardsFromTomorrow = (ids: string[]) =>
    filter(ids, (id) => id === 'occurrence_2' || (id.startsWith('habit_1::') && Number(id.split('::')[1]) >= nextSlot))

  it('takes that card and every later one off the lane, and the earlier ones stay', () => {
    openWithLaterMember()
    expect(cardsFromTomorrow(laneIds())).not.toEqual([])

    cutFromTomorrow()

    expect(cardsFromTomorrow(laneIds())).toEqual([])
    expect(cardsFromTomorrow(laneIds(today))).toEqual([])
    expect(laneIds()).toContain('habit_1')
    expect(laneIds(completed)).toContain('occurrence_0')
    expect(get(opened('habit_1'), ['recurrence', 'endAt'])).toBe(nextSlot - 1)
    expect(get(opened('habit_1'), ['recurrence', 'exceptionOccurrences']) ?? []).toEqual([])
  })

  it('keeps the Series head on the lane and openable once the server accepts the cut', async () => {
    openWithLaterMember()
    cutFromTomorrow()

    await goOnline()

    expect(laneIds()).toContain('habit_1')
    expect(opened('habit_1')).toMatchObject({ _id: 'habit_1' })
    expect(get(opened('habit_1'), ['recurrence', 'endAt'])).toBe(nextSlot - 1)
    expect(cardsFromTomorrow(laneIds())).toEqual([])
  })

  it('matches what the server keeps once the drain sends it', async () => {
    openWithLaterMember()
    cutFromTomorrow()
    const offline = laneIds()

    await goOnline()

    expect(t.server.callsTo('deleteTask')).toEqual([
      { taskId: 'habit_1', occurrenceDueTime: nextSlot, deleteAllNext: true },
    ])
    expect(map(t.server.tasks(), '_id')).not.toContain('occurrence_2')
    hydrateFromServer()
    expect(laneIds()).toEqual(offline)
  })
})

describe('reading a lane while a plain delete waits', () => {
  /** JSON parses one lane read makes on a copy of `size` plain Tasks with one write waiting. */
  const parsesOneRead = (size: number, waiting: WriteIntent) => {
    t = openTestDeviceCopy()
    for (let index = 0; index < size; index += 1) t.server.seedTask(taskRow(`task_${index}`, 'Errand'))
    hydrateFromServer()
    write(waiting)
    const parse = vi.spyOn(JSON, 'parse')
    scoped().watch({ type: 'tasks', lane: inbox }).get()
    const count = parse.mock.calls.length
    parse.mockRestore()
    t.close()
    return count
  }
  const growth = (waiting: WriteIntent) => parsesOneRead(40, waiting) - parsesOneRead(10, waiting)

  it('costs no more per row than a waiting complete', () => {
    const afterDelete = growth({ type: 'deleteTask', taskId: 'task_1' })
    const afterComplete = growth({ type: 'completeTask', taskId: 'task_1' })
    t = openTestDeviceCopy()

    expect(afterDelete).toBe(afterComplete)
  })
})
