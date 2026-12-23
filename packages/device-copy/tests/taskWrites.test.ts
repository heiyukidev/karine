/**
 * The rules each Task write keeps beyond its paint and send: which writes the Device copy
 * refuses up front, where a Create lands, how unsent writes merge, and how a later write
 * clears an earlier Refused write of the same kind (ADR-0010).
 */
import { find, get, map } from 'lodash'
import { afterEach, describe, expect, it } from 'vitest'

import type { TaskLane, WriteIntent } from '../index'
import { openTestDeviceCopy, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const inbox: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } }
const SLOT = 1_700_000_000_000

let t: TestDeviceCopy
afterEach(() => t.close())

const scoped = () => t.copy.scope(who)
const laneTasks = () => scoped().watch({ type: 'tasks', lane: inbox }).get().tasks
const opened = (taskId: string) => scoped().watch({ type: 'task', taskId }).get()
const didNotSave = (targetId: string) => scoped().watch({ type: 'didNotSave', targetId }).get()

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

const habitRow = taskRow('habit_1', 'Stretch', {
  taskType: 'habit',
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, exceptionOccurrences: [] },
})

const open = (lists: unknown[] = [{ _id: 'team_inbox', orgId: 'org_1', name: 'Inbox', isDeletable: false }]) => {
  t = openTestDeviceCopy()
  for (const list of lists) t.server.seedList(list as { _id: string })
  t.server.seedTask(taskRow('task_1', 'Buy milk'))
  t.server.seedTask(habitRow)
  scoped().hydrate({ lane: inbox, loadedAt: t.clock.now(), tasks: t.server.tasks(), lists: t.server.lists() })
  t.clock.advance(1_000)
}

const write = (intent: WriteIntent) => {
  const result = scoped().write(intent)
  t.clock.advance(1_000)
  return result
}

const drainRefusing = async (method: Parameters<TestDeviceCopy['server']['refuseNext']>[0]) => {
  t.server.refuseNext(method)
  t.copy.hold(who.userId)
  t.server.setOnline(true)
  await t.copy.whenIdle()
  t.server.setOnline(false)
}

describe('a write the Device copy refuses up front', () => {
  it('needs a scope for a recurrence edit', () => {
    open()

    expect(
      write({ type: 'editTask', taskId: 'habit_1', patch: { recurrence: { rrule: 'FREQ=WEEKLY', timezone: 'UTC' } } }),
    ).toEqual({ ok: false, reason: 'scope_needed' })
  })

  it.each<WriteIntent>([
    { type: 'editTask', taskId: 'task_1', patch: { title: 'Nope' } },
    { type: 'completeTask', taskId: 'task_1' },
    { type: 'deleteTask', taskId: 'task_1' },
  ])('refuses $type with no User and leaves nothing to send', async (intent) => {
    open()

    expect(t.copy.scope({ userId: '', orgId: 'org_1' }).write(intent)).toMatchObject({ ok: false })
    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()
    expect(t.server.calls).toEqual([])
  })

  it('leaves an empty compose idle', () => {
    open()

    expect(write({ type: 'createTask', create: { title: '  ', teamId: 'team_inbox' } })).toEqual({
      ok: false,
      reason: 'idle',
    })
  })
})

describe('where a Create lands', () => {
  it('blocks with no List when nothing names one', () => {
    open([])

    expect(write({ type: 'createTask', create: { title: 'Call mum' } })).toMatchObject({
      ok: false,
      reason: 'no-team',
    })
  })

  it("falls back to the Last org's Inbox", async () => {
    open([])
    t.copy.session.rememberOrg({ userId: 'user_a', orgId: 'org_1', inboxTeamId: 'team_remembered' })

    write({ type: 'createTask', create: { title: 'Call mum' } })
    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(t.server.callsTo('createTask')).toEqual([expect.objectContaining({ teamId: 'team_remembered' })])
  })

  it("falls back to the Device copy's Inbox List when the Last org is another org", async () => {
    open()
    t.copy.session.rememberOrg({ userId: 'user_a', orgId: 'org_2', inboxTeamId: 'team_elsewhere' })

    write({ type: 'createTask', create: { title: 'Call mum' } })
    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(t.server.callsTo('createTask')).toEqual([expect.objectContaining({ teamId: 'team_inbox' })])
  })
})

describe('a Create with an attachment', () => {
  const pdf = {
    id: 'file-1',
    uri: 'file:///tmp/note.pdf',
    contentType: 'application/pdf',
    fileName: 'note.pdf',
    sizeBytes: 120,
  }

  it('paints offline without uploading, and keeps the file for the send', () => {
    open()

    const created = write({
      type: 'createTask',
      create: { title: 'Read this', teamId: 'team_inbox' },
      stagedAttachments: [pdf],
    })

    expect(created).toMatchObject({ ok: true })
    expect(find(laneTasks(), { title: 'Read this' })).not.toHaveProperty('attachmentStorageIds')
    expect(t.server.calls).toEqual([])
  })

  it('blocks a file type the app does not support and keeps nothing', async () => {
    open()

    const created = write({
      type: 'createTask',
      create: { title: 'Zip', teamId: 'team_inbox' },
      stagedAttachments: [{ ...pdf, contentType: 'application/zip', fileName: 'note.zip' }],
    })

    expect(created).toMatchObject({
      ok: false,
      reason: 'attachment-invalid',
      message: expect.stringContaining('not supported'),
    })
    expect(map(laneTasks(), 'title')).not.toContain('Zip')
    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()
    expect(t.server.callsTo('createTask')).toEqual([])
  })

  it('creates offline on a phone without Web Crypto', () => {
    open()
    const realCrypto = globalThis.crypto
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined })
    try {
      expect(write({ type: 'createTask', create: { title: 'Offline milk', teamId: 'team_inbox' } })).toMatchObject({
        ok: true,
      })
    } finally {
      Object.defineProperty(globalThis, 'crypto', { configurable: true, value: realCrypto })
    }
  })
})

describe('unsent writes', () => {
  it('merge two edits of one Task into one send', async () => {
    open()
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })
    write({ type: 'editTask', taskId: 'task_1', patch: { description: 'The big carton' } })

    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(t.server.callsTo('updateTask')).toEqual([
      expect.objectContaining({ taskId: 'task_1', title: 'Buy oat milk', description: 'The big carton' }),
    ])
  })
})

describe('unsent writes across Archive', () => {
  it('merge a second unarchive into the first, after the archive', async () => {
    open()
    write({ type: 'archiveTask', taskId: 'task_1' })
    write({ type: 'unarchiveTask', taskId: 'task_1' })
    write({ type: 'unarchiveTask', taskId: 'task_1' })

    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(map(t.server.calls, 'method')).toEqual(['archiveTask', 'unarchiveTask'])
    expect(find(t.server.tasks(), { _id: 'task_1' })).toMatchObject({ status: 'active' })
  })
})

describe('a delete queued in another org', () => {
  it('is kept to send, and removes the unsent Create it names, which never reaches the server', async () => {
    open()
    const created = write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })
    const createId = created.ok ? created.id! : ''

    expect(
      t.copy.scope({ userId: who.userId, orgId: 'org_2' }).write({ type: 'deleteTask', taskId: createId }),
    ).toEqual({
      ok: true,
    })
    expect(map(laneTasks(), 'title')).toContain('Call mum')

    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(t.server.calls).toEqual([])
    expect(map(laneTasks(), 'title')).not.toContain('Call mum')
  })
})

describe('a later write over a Refused write', () => {
  it('a new edit clears the mark of a Refused edit', async () => {
    open()
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })
    await drainRefusing('updateTask')
    expect(didNotSave('task_1')).toBe(true)

    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy soy milk' } })

    expect(didNotSave('task_1')).toBe(false)
    expect(find(laneTasks(), { id: 'task_1' })?.title).toBe('Buy soy milk')
  })

  it('a new complete clears the mark of a Refused complete', async () => {
    open()
    write({ type: 'completeTask', taskId: 'task_1' })
    await drainRefusing('completeTask')

    write({ type: 'completeTask', taskId: 'task_1' })

    expect(didNotSave('task_1')).toBe(false)
  })

  it('a complete leaves the mark of a Refused edit', async () => {
    open()
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })
    await drainRefusing('updateTask')

    write({ type: 'completeTask', taskId: 'task_1' })

    expect(didNotSave('task_1')).toBe(true)
  })
})

describe('a Series occurrence', () => {
  it('completing one slot keeps the Series active and sends the slot', async () => {
    open()

    write({ type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: SLOT })

    expect(opened('habit_1')).toMatchObject({ status: 'active' })
    expect(get(opened('habit_1'), ['recurrence', 'exceptionOccurrences'])).toEqual([SLOT])
    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()
    expect(t.server.callsTo('completeTask')).toEqual([
      expect.objectContaining({ taskId: 'habit_1', occurrenceDueTime: SLOT }),
    ])
  })

  it('uncompleting that slot takes it back off the Series', () => {
    open()
    write({ type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: SLOT })

    write({ type: 'uncompleteTask', taskId: 'habit_1', occurrenceDueTime: SLOT })

    expect(opened('habit_1')).toMatchObject({ status: 'active' })
    expect(get(opened('habit_1'), ['recurrence', 'exceptionOccurrences']) ?? []).toEqual([])
  })

  it('a new occurrence complete leaves the mark of a Refused complete of another occurrence', async () => {
    open()
    write({ type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: SLOT })
    await drainRefusing('completeTask')

    write({ type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: SLOT + 86_400_000 })

    expect(didNotSave('habit_1')).toBe(true)
  })

  it('a new occurrence complete stops carrying occurrences the server refused', async () => {
    open()
    write({ type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: SLOT })
    await drainRefusing('completeTask')

    write({ type: 'completeTask', taskId: 'habit_1', occurrenceDueTime: SLOT + 86_400_000 })

    expect(get(opened('habit_1'), ['recurrence', 'exceptionOccurrences'])).toEqual([SLOT + 86_400_000])
  })

  it('deleting a slot and all next sends the slot and the all-next flag', async () => {
    open()

    write({ type: 'deleteTask', taskId: 'habit_1', occurrenceDueTime: SLOT, deleteAllNext: true })
    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(t.server.callsTo('deleteTask')).toEqual([
      { taskId: 'habit_1', occurrenceDueTime: SLOT, deleteAllNext: true },
    ])
  })

  it('archiving one slot sends the slot aimed at the Series root', async () => {
    open()

    write({ type: 'archiveTask', taskId: 'habit_1', occurrenceDueTime: SLOT })
    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(
      map(t.server.callsTo('archiveTask'), (args) => [get(args, 'taskId'), get(args, 'occurrenceDueTime')]),
    ).toEqual([['habit_1', SLOT]])
  })
})
