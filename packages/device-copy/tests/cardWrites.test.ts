/**
 * Two Virtual cards of one Series written offline, the second while the first is still unsent. Each
 * card write lays only its own slot on the Series head, so when the server refuses one, its card
 * comes back with a didn't-save mark (ADR-0010) and the other card's write never carries it
 * (ADR-0017): not on the lanes, the opened Series, the copy once the other is accepted, a restart,
 * or the next load.
 */
import { find, get, map } from 'lodash'
import { afterEach, describe, expect, it } from 'vitest'

import { openDeviceCopy, type TaskLane, type WriteIntent } from '../index'
import { countingIds, openTestDeviceCopy, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const inbox: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } }

const day = 86_400_000
const habitDue = 1_699_952_400_000
const tomorrow = habitDue + day
const later = habitDue + 2 * day
const cardId = (slot: number) => `habit_1::${slot}`

let t: TestDeviceCopy
afterEach(() => t.close())

const scoped = () => t.copy.scope(who)
const laneIds = () => map(scoped().watch({ type: 'tasks', lane: inbox }).get().tasks, 'id')
const exceptionsOpened = () =>
  get(scoped().watch({ type: 'task', taskId: 'habit_1' }).get(), ['recurrence', 'exceptionOccurrences']) ?? []
const didNotSave = () => scoped().watch({ type: 'didNotSave', targetId: 'habit_1' }).get()
const outboxStatuses = () =>
  map(t.sql.getAllSync<{ status: string }>('SELECT status FROM pending_writes ORDER BY created_at', []), 'status')
const exceptionsOnServer = () =>
  get(
    find(t.server.tasks(), (task) => task._id === 'habit_1'),
    ['recurrence', 'exceptionOccurrences'],
  ) ?? []

const openLoaded = () => {
  t = openTestDeviceCopy()
  t.server.seedTask({
    _id: 'habit_1',
    id: 'habit_1',
    title: 'Stretch',
    teamId: 'team_inbox',
    ownerId: 'user_a',
    status: 'active',
    priority: 'Neutral',
    createdAt: 1_600_000_000_000,
    taskType: 'habit',
    dueTime: habitDue,
    recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
  })
  load()
}

const load = () => {
  scoped().hydrate({ lane: inbox, loadedAt: t.clock.now(), tasks: t.server.tasks() })
  t.clock.advance(1_000)
}

const write = (intent: WriteIntent) => {
  expect(scoped().write(intent)).toEqual({ ok: true })
  t.clock.advance(1_000)
}

const goOnline = async () => {
  t.copy.hold(who.userId)
  t.server.setOnline(true)
  await t.copy.whenIdle()
  t.server.setOnline(false)
}

/** A restart: a new Device copy over the same database. */
const laneIdsAfterRestart = () =>
  map(
    openDeviceCopy({ sql: t.sql, server: t.server, clock: t.clock, ids: countingIds('again') })
      .scope(who)
      .watch({ type: 'tasks', lane: inbox })
      .get().tasks,
    'id',
  )

const firstWrites = [
  ['deleted', 'deleteTask', { type: 'deleteTask', taskId: 'habit_1', occurrenceDueTime: tomorrow }],
  ['completed', 'completeTask', { type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: tomorrow }],
  ['archived', 'archiveTask', { type: 'archiveTask', taskId: 'habit_1', occurrenceDueTime: tomorrow }],
] as const

const completeLater: WriteIntent = { type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: later }

describe.each(firstWrites)('a card %s offline, then a later card completed', (_name, method, first) => {
  it('brings the refused card back once the server accepts the complete', async () => {
    openLoaded()
    write(first)
    write(completeLater)
    t.server.refuseNext(method)

    await goOnline()

    expect(outboxStatuses()).toEqual(['refused'])
    expect(exceptionsOnServer()).toEqual([later])
    expect(didNotSave()).toBe(true)
    expect(laneIds()).toContain(cardId(tomorrow))
    expect(laneIds()).not.toContain(cardId(later))
    expect(exceptionsOpened()).toEqual([later])
    expect(laneIdsAfterRestart()).toContain(cardId(tomorrow))
    expect(laneIdsAfterRestart()).not.toContain(cardId(later))

    load()

    expect(laneIds()).toContain(cardId(tomorrow))
    expect(laneIds()).not.toContain(cardId(later))
    expect(exceptionsOpened()).toEqual([later])
  })

  it('brings the refused card back while the complete is still unsent', async () => {
    openLoaded()
    write(first)
    write(completeLater)
    t.server.refuseNext(method)
    t.server.throwNext('completeTask', new Error('Not authenticated'))

    await goOnline()

    expect(outboxStatuses()).toEqual(['refused', 'pending'])
    expect(didNotSave()).toBe(true)
    expect(laneIds()).toContain(cardId(tomorrow))
    expect(laneIds()).not.toContain(cardId(later))
    expect(exceptionsOpened()).toEqual([later])
    expect(laneIdsAfterRestart()).toContain(cardId(tomorrow))
    expect(laneIdsAfterRestart()).not.toContain(cardId(later))

    load()

    expect(laneIds()).toContain(cardId(tomorrow))
    expect(laneIds()).not.toContain(cardId(later))
    expect(exceptionsOpened()).toEqual([later])

    await goOnline()

    expect(t.server.callsTo('completeTask')).toContainEqual({ taskId: 'habit_1', occurrenceDueTime: later })
    expect(exceptionsOnServer()).toEqual([later])
    expect(laneIds()).toContain(cardId(tomorrow))
    expect(laneIds()).not.toContain(cardId(later))
  })
})

describe.each(firstWrites.filter(([, method]) => method !== 'completeTask'))(
  'a card %s offline, then a later card completed the server refuses',
  (_name, _method, first) => {
    it('keeps the first card off and brings the later card back', async () => {
      openLoaded()
      write(first)
      write(completeLater)
      t.server.refuseNext('completeTask')

      await goOnline()

      expect(outboxStatuses()).toEqual(['refused'])
      expect(exceptionsOnServer()).toEqual([tomorrow])
      expect(didNotSave()).toBe(true)
      expect(laneIds()).not.toContain(cardId(tomorrow))
      expect(laneIds()).toContain(cardId(later))
      expect(exceptionsOpened()).toEqual([tomorrow])
      expect(laneIdsAfterRestart()).not.toContain(cardId(tomorrow))
      expect(laneIdsAfterRestart()).toContain(cardId(later))

      load()

      expect(laneIds()).not.toContain(cardId(tomorrow))
      expect(laneIds()).toContain(cardId(later))
    })
  },
)

describe('a card completed offline, then a later card deleted', () => {
  it('brings the refused card back once the server accepts the delete', async () => {
    openLoaded()
    write({ type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: tomorrow })
    write({ type: 'deleteTask', taskId: 'habit_1', occurrenceDueTime: later })
    t.server.refuseNext('completeTask')

    await goOnline()

    expect(exceptionsOnServer()).toEqual([later])
    expect(didNotSave()).toBe(true)
    expect(laneIds()).toContain(cardId(tomorrow))
    expect(laneIds()).not.toContain(cardId(later))
    expect(exceptionsOpened()).toEqual([later])

    load()

    expect(laneIds()).toContain(cardId(tomorrow))
    expect(laneIds()).not.toContain(cardId(later))
  })
})

describe('a card written twice offline', () => {
  it('stays off after archive then unarchive, as the server leaves it', async () => {
    openLoaded()
    write({ type: 'archiveTask', taskId: 'habit_1', occurrenceDueTime: tomorrow })
    write({ type: 'unarchiveTask', taskId: 'habit_1', occurrenceDueTime: tomorrow })

    expect(laneIds()).not.toContain(cardId(tomorrow))

    await goOnline()
    load()

    expect(exceptionsOnServer()).toEqual([tomorrow])
    expect(laneIds()).not.toContain(cardId(tomorrow))
  })

  it('comes back after complete then uncomplete, on the phone and on the server', async () => {
    openLoaded()
    write({ type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: tomorrow })
    write({ type: 'uncompleteTask', taskId: 'habit_1', occurrenceDueTime: tomorrow })

    expect(laneIds()).toContain(cardId(tomorrow))

    await goOnline()
    load()

    expect(exceptionsOnServer()).toEqual([])
    expect(laneIds()).toContain(cardId(tomorrow))
    expect(exceptionsOpened()).toEqual([])
  })
})
