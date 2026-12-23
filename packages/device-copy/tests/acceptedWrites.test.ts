/**
 * An accepted write leaves the outbox, so the Device copy must show what it painted until the
 * next load brings the server's rows. These scenarios aim at Tasks the copy holds only through a
 * Series head: a Virtual card, and a head loaded from Virtual rows alone.
 */
import { filter, find, get, map } from 'lodash'
import { afterEach, describe, expect, it } from 'vitest'

import { openDeviceCopy, type TaskLane } from '../index'
import { countingIds, openTestDeviceCopy, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const inbox: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } }
const activeInbox: TaskLane = {
  dataSource: 'listForCurrentUser',
  query: { orgId: 'org_1', teamIds: ['team_inbox'], status: 'active' },
}
const today: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', status: 'active' } }
const completed: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', status: 'completed' } }

let t: TestDeviceCopy
afterEach(() => t.close())

const scoped = () => t.copy.scope(who)
const lane = (of: TaskLane = inbox) => scoped().watch({ type: 'tasks', lane: of }).get().tasks
const laneIds = (of: TaskLane = inbox) => map(lane(of), 'id')
const opened = (taskId: string) => scoped().watch({ type: 'task', taskId }).get()

const hydrate = (tasks: unknown[], of: TaskLane = inbox) => {
  scoped().hydrate({ lane: of, loadedAt: t.clock.now(), tasks })
  t.clock.advance(1_000)
}

const drain = async () => {
  t.copy.hold(who.userId)
  t.server.setOnline(true)
  await t.copy.whenIdle()
}

const outbox = () => t.sql.getAllSync<{ id: string }>('SELECT id FROM pending_writes', [])
const settled = () => t.sql.getAllSync<{ id: string }>('SELECT id FROM settled_card_writes', [])

describe('an accepted edit on a Virtual card', () => {
  const habitDue = 1_699_952_400_000
  const nextSlot = 1_700_038_800_000
  const cardId = `habit_1::${nextSlot}`
  const habit = {
    _id: 'habit_1',
    id: 'habit_1',
    title: 'Stretch',
    teamId: 'team_inbox',
    ownerId: 'user_a',
    status: 'active',
    taskType: 'habit',
    createdAt: 1_600_000_000_000,
    dueTime: habitDue,
    recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
  }

  const editCard = async () => {
    t = openTestDeviceCopy()
    hydrate([habit])
    scoped().write({ type: 'editTask', taskId: cardId, scope: 'thisOccurrence', patch: { title: 'Stretch twice' } })
    expect(find(lane(), { id: cardId })).toMatchObject({ title: 'Stretch twice' })
    // The server materializes the occurrence on this update. The fake accepts once it holds a row there.
    t.server.seedTask({ ...habit, _id: cardId, id: cardId })
    await drain()
    expect(outbox()).toEqual([])
  }

  it('keeps the card painted after the server accepts it', async () => {
    await editCard()

    expect(find(lane(), { id: cardId })).toMatchObject({ title: 'Stretch twice' })
    expect(filter(lane(), (task) => get(task, 'dueTime') === nextSlot)).toHaveLength(1)
  })

  it('gives the card up to the occurrence the next load brings', async () => {
    await editCard()
    hydrate([
      habit,
      {
        ...habit,
        _id: 'occurrence_1',
        id: 'occurrence_1',
        title: 'Stretch twice',
        dueTime: nextSlot,
        originalOccurrenceDueTime: nextSlot,
        recurrence: { ...habit.recurrence, rootTaskId: 'habit_1' },
      },
    ])

    expect(map(lane(), 'id')).toContain('occurrence_1')
    expect(map(lane(), 'id')).not.toContain(cardId)
  })

  // The edit paints the card its head computes, so the head's exceptions and the slot's
  // settled member hide the edited card the way they hide any card.
  it('takes the edited card off the lane when it is completed offline', async () => {
    await editCard()
    t.server.setOnline(false)
    expect(scoped().write({ type: 'completeTask', taskId: cardId }).ok).toBe(true)

    expect(laneIds(activeInbox)).not.toContain(cardId)
  })

  it('takes the edited card off the lane when its slot is completed offline', async () => {
    await editCard()
    t.server.setOnline(false)
    expect(scoped().write({ type: 'completeTask', taskId: cardId, occurrenceDueTime: nextSlot }).ok).toBe(true)

    expect(laneIds(activeInbox)).not.toContain(cardId)
  })

  it('takes the edited card off the lane when its slot is archived offline', async () => {
    await editCard()
    t.server.setOnline(false)
    expect(scoped().write({ type: 'archiveTask', taskId: cardId, occurrenceDueTime: nextSlot }).ok).toBe(true)

    expect(laneIds(activeInbox)).not.toContain(cardId)
  })

  it('keeps the edited card off the lane once a complete of its slot is accepted', async () => {
    await editCard()
    t.server.seedTask(habit)
    expect(scoped().write({ type: 'completeTask', taskId: cardId, occurrenceDueTime: nextSlot }).ok).toBe(true)
    await t.copy.whenIdle()
    expect(outbox()).toEqual([])

    expect(laneIds(activeInbox)).not.toContain(cardId)
  })

  it('brings the edited card back when the server refuses the complete of its slot', async () => {
    await editCard()
    t.server.refuseNext('completeTask')
    expect(scoped().write({ type: 'completeTask', taskId: cardId, occurrenceDueTime: nextSlot }).ok).toBe(true)
    await t.copy.whenIdle()
    expect(t.server.callsTo('completeTask')).toHaveLength(1)

    expect(find(lane(activeInbox), { id: cardId })).toMatchObject({ title: 'Stretch twice' })
  })

  it('lets go of the accepted edit once a load settles its slot', async () => {
    await editCard()
    expect(settled()).toHaveLength(1)
    hydrate([
      habit,
      {
        ...habit,
        _id: 'occurrence_1',
        id: 'occurrence_1',
        dueTime: nextSlot,
        originalOccurrenceDueTime: nextSlot,
        recurrence: { ...habit.recurrence, rootTaskId: 'habit_1' },
      },
    ])

    expect(settled()).toEqual([])
  })

  it('shows a later edit still in the outbox over the accepted one', async () => {
    await editCard()
    t.server.setOnline(false)
    scoped().write({ type: 'editTask', taskId: cardId, scope: 'thisOccurrence', patch: { title: 'Stretch thrice' } })

    expect(find(lane(), { id: cardId })).toMatchObject({ title: 'Stretch thrice' })
  })

  it('keeps an accepted edit to its own org, where another org neither shows nor drops it', async () => {
    await editCard()
    const otherOrg = t.copy.scope({ userId: who.userId, orgId: 'org_2' })
    const otherInbox: TaskLane = {
      dataSource: 'listForCurrentUser',
      query: { orgId: 'org_2', teamIds: ['team_inbox'] },
    }
    const occurrence = {
      ...habit,
      _id: 'occurrence_1',
      id: 'occurrence_1',
      dueTime: nextSlot,
      originalOccurrenceDueTime: nextSlot,
      recurrence: { ...habit.recurrence, rootTaskId: 'habit_1' },
    }
    otherOrg.hydrate({ lane: otherInbox, loadedAt: t.clock.now(), tasks: [habit] })

    expect(find(otherOrg.watch({ type: 'tasks', lane: otherInbox }).get().tasks, { id: cardId })).toMatchObject({
      title: 'Stretch',
    })

    otherOrg.hydrate({ lane: otherInbox, loadedAt: t.clock.now(), tasks: [habit, occurrence] })

    expect(find(lane(), { id: cardId })).toMatchObject({ title: 'Stretch twice' })
  })

  it('lets go of the accepted edit once a complete of its slot is accepted, so an uncomplete shows the card unedited', async () => {
    await editCard()
    t.server.seedTask(habit)
    expect(scoped().write({ type: 'completeTask', taskId: cardId, occurrenceDueTime: nextSlot }).ok).toBe(true)
    await t.copy.whenIdle()
    expect(outbox()).toEqual([])
    t.server.setOnline(false)
    expect(scoped().write({ type: 'uncompleteTask', taskId: cardId, occurrenceDueTime: nextSlot }).ok).toBe(true)

    expect(find(lane(activeInbox), { id: cardId })).toMatchObject({ title: 'Stretch' })
  })

  it('hides the edited card when its completed occurrence arrives through another lane', async () => {
    await editCard()
    hydrate(
      [
        {
          ...habit,
          _id: 'occurrence_1',
          id: 'occurrence_1',
          title: 'Stretch twice',
          status: 'completed',
          completedAt: nextSlot,
          dueTime: nextSlot,
          originalOccurrenceDueTime: nextSlot,
          recurrence: { ...habit.recurrence, rootTaskId: 'habit_1' },
        },
      ],
      completed,
    )

    expect(laneIds(today)).not.toContain(cardId)
  })

  it('keeps the edit on the card, and a completed card off the lane, after a restart', async () => {
    await editCard()
    const reopened = () =>
      openDeviceCopy({ sql: t.sql, server: t.server, clock: t.clock, ids: countingIds('again') })
        .scope(who)
        .watch({ type: 'tasks', lane: activeInbox })
        .get().tasks
    expect(find(reopened(), { id: cardId })).toMatchObject({ title: 'Stretch twice' })

    t.server.setOnline(false)
    expect(scoped().write({ type: 'completeTask', taskId: cardId }).ok).toBe(true)

    expect(map(reopened(), 'id')).not.toContain(cardId)
  })
})

describe('an accepted complete on a card whose head the copy holds only as a Series head', () => {
  const recurrence = { rrule: 'FREQ=DAILY', timezone: 'UTC', rootTaskId: 'series_root' }
  const slot = 1_700_000_000_000
  const earlier = 1_699_000_000_000
  const card = {
    _id: `series_root::${slot}`,
    id: `series_root::${slot}`,
    title: 'Stretch',
    teamId: 'team_inbox',
    status: 'active',
    dueTime: slot,
    recurrence: { ...recurrence, isActive: true, exceptionOccurrences: [earlier] },
  }

  it('keeps the card off the lane and the head whole after the server accepts it', async () => {
    t = openTestDeviceCopy()
    hydrate([card])
    expect(scoped().write({ type: 'completeTask', taskId: card.id, occurrenceDueTime: slot }).ok).toBe(true)
    expect(map(lane(), 'id')).not.toContain(card.id)
    t.server.seedTask({ _id: 'series_root', id: 'series_root', title: 'Stretch', status: 'active' })
    await drain()
    expect(outbox()).toEqual([])

    expect(map(lane(), 'id')).not.toContain(card.id)
    expect(get(opened(card.id), ['recurrence', 'exceptionOccurrences'])).toEqual([earlier, slot])
    expect(opened('series_root')).toBeNull()
  })
})
