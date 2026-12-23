/**
 * Each write intent, end to end: write offline, watch the paint, go online held, wait for the
 * drain, check what the server got, then hydrate from the server and watch its row.
 */
import { find, map } from 'lodash'
import { afterEach, describe, expect, it } from 'vitest'

import type { TaskLane, WriteIntent } from '../index'
import { openTestDeviceCopy, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const inbox: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } }

let t: TestDeviceCopy
afterEach(() => t.close())

const scoped = () => t.copy.scope(who)
const laneTasks = () => scoped().watch({ type: 'tasks', lane: inbox }).get().tasks
const opened = (taskId: string) => scoped().watch({ type: 'task', taskId }).get()
const lists = () => scoped().watch({ type: 'lists' }).get()
const tags = () => scoped().watch({ type: 'tags' }).get()

const hydrateFromServer = () => {
  scoped().hydrate({
    lane: inbox,
    loadedAt: t.clock.now(),
    tasks: t.server.tasks(),
    lists: t.server.lists(),
    tags: t.server.tags(),
  })
}

const goOnline = async () => {
  t.copy.hold(who.userId)
  t.server.setOnline(true)
  await t.copy.whenIdle()
}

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

const habitRow = (id: string, title: string) =>
  taskRow(id, title, {
    taskType: 'habit',
    recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
  })

/** A signed-in phone that loaded the Inbox, one task, one habit and one Tag, then went offline. */
const openLoaded = () => {
  t = openTestDeviceCopy()
  t.server.seedList({ _id: 'team_inbox', orgId: 'org_1', name: 'Inbox', isDeletable: false })
  t.server.seedList({ _id: 'team_home', orgId: 'org_1', name: 'Home', isDeletable: true })
  t.server.seedTask(taskRow('task_1', 'Buy milk'))
  t.server.seedTask(habitRow('habit_1', 'Stretch'))
  t.server.seedTag({ _id: 'tag_1', title: 'errands', teamId: 'team_inbox', color: 'red', status: 'active' })
  hydrateFromServer()
  t.clock.advance(1_000)
}

const write = (intent: WriteIntent) => {
  const result = scoped().write(intent)
  t.clock.advance(1_000)
  return result
}

describe('createTask', () => {
  it('paints offline, sends the Create id once online, and shows the server row after hydrate', async () => {
    openLoaded()

    expect(write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })).toEqual({
      ok: true,
      id: 'create_1',
    })
    expect(map(laneTasks(), 'title')).toContain('Call mum')
    expect(t.server.calls).toEqual([])

    await goOnline()

    expect(t.server.callsTo('createTask')).toEqual([
      expect.objectContaining({ title: 'Call mum', teamId: 'team_inbox', createId: 'create_1' }),
    ])
    hydrateFromServer()
    const created = find(laneTasks(), { title: 'Call mum' })
    expect(created?.id).toMatch(/^server_task_/)
    expect(map(laneTasks(), 'title').filter((title) => title === 'Call mum')).toHaveLength(1)
  })
})

describe('editTask', () => {
  it('paints the new title offline and sends the patch', async () => {
    openLoaded()

    expect(write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })).toEqual({ ok: true })
    expect(find(laneTasks(), { id: 'task_1' })?.title).toBe('Buy oat milk')

    await goOnline()

    expect(t.server.callsTo('updateTask')).toEqual([
      expect.objectContaining({ taskId: 'task_1', title: 'Buy oat milk' }),
    ])
    hydrateFromServer()
    expect(find(laneTasks(), { id: 'task_1' })?.title).toBe('Buy oat milk')
  })
})

describe('named status writes', () => {
  it.each([
    ['completeTask', 'completeTask', 'completed'],
    ['archiveTask', 'archiveTask', 'archived'],
  ] as const)('%s paints the status offline and sends it', async (type, method, status) => {
    openLoaded()

    expect(write({ type, taskId: 'task_1' })).toEqual({ ok: true })
    expect(opened('task_1')?.status).toBe(status)

    await goOnline()

    expect(t.server.callsTo(method)).toEqual([expect.objectContaining({ taskId: 'task_1' })])
    hydrateFromServer()
    expect(opened('task_1')?.status).toBe(status)
  })

  it.each([
    ['uncompleteTask', 'uncompleteTask', 'completed'],
    ['unarchiveTask', 'unarchiveTask', 'archived'],
  ] as const)('%s paints the task active offline and sends it', async (type, method, from) => {
    openLoaded()
    t.server.seedTask(taskRow('task_1', 'Buy milk', { status: from }))
    hydrateFromServer()

    expect(write({ type, taskId: 'task_1' })).toEqual({ ok: true })
    expect(opened('task_1')?.status).toBe('active')

    await goOnline()

    expect(t.server.callsTo(method)).toEqual([expect.objectContaining({ taskId: 'task_1' })])
    hydrateFromServer()
    expect(opened('task_1')?.status).toBe('active')
  })
})

describe('deleteTask', () => {
  it('sends the delete once online and the hydrate drops the row', async () => {
    openLoaded()

    expect(write({ type: 'deleteTask', taskId: 'task_1' })).toEqual({ ok: true })

    await goOnline()

    expect(t.server.callsTo('deleteTask')).toEqual([expect.objectContaining({ taskId: 'task_1' })])
    hydrateFromServer()
    expect(find(laneTasks(), { id: 'task_1' })).toBeUndefined()
  })

  it('hides a task deleted offline before the drain sends the delete', () => {
    openLoaded()

    write({ type: 'deleteTask', taskId: 'task_1' })

    expect(find(laneTasks(), { id: 'task_1' })).toBeUndefined()
  })
})

describe('Lists', () => {
  it('createList paints offline and sends the Create id', async () => {
    openLoaded()

    const result = write({ type: 'createList', name: 'Garden' })
    expect(result).toEqual({ ok: true, id: 'create_1' })
    expect(map(lists(), 'name')).toContain('Garden')

    await goOnline()

    expect(t.server.callsTo('createList')).toEqual([{ name: 'Garden', orgId: 'org_1', createId: 'create_1' }])
    hydrateFromServer()
    expect(map(lists(), 'name').filter((name) => name === 'Garden')).toHaveLength(1)
    expect(find(lists(), { name: 'Garden' })?._id).toMatch(/^server_list_/)
  })

  it('editList paints the new name offline and sends it', async () => {
    openLoaded()

    expect(write({ type: 'editList', listId: 'team_home', patch: { name: 'House' } })).toEqual({ ok: true })
    expect(find(lists(), { _id: 'team_home' })?.name).toBe('House')

    await goOnline()

    expect(t.server.callsTo('updateList')).toEqual([{ teamId: 'team_home', name: 'House' }])
    hydrateFromServer()
    expect(find(lists(), { _id: 'team_home' })?.name).toBe('House')
  })

  it('editList sends a known List kind and leaves out one this build does not know', async () => {
    openLoaded()
    write({ type: 'editList', listId: 'team_home', patch: { kind: 'collection' } })
    await goOnline()
    t.server.setOnline(false)

    write({ type: 'editList', listId: 'team_home', patch: { name: 'Movies', kind: 'shelf' as never } })
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(t.server.callsTo('updateList')).toEqual([
      { teamId: 'team_home', kind: 'collection' },
      { teamId: 'team_home', name: 'Movies' },
    ])
  })

  it('archiveList marks the List archived offline and sends the archive', async () => {
    openLoaded()

    expect(write({ type: 'archiveList', listId: 'team_home' })).toEqual({ ok: true })
    expect(find(lists(), { _id: 'team_home' })?.isActive).toBe(false)

    await goOnline()

    expect(t.server.callsTo('archiveList')).toEqual([{ teamId: 'team_home' }])
    hydrateFromServer()
    expect(find(lists(), { _id: 'team_home' })?.isActive).toBe(false)
  })

  it('unarchiveList restores an archived List offline, after an archive made offline too', async () => {
    openLoaded()

    write({ type: 'archiveList', listId: 'team_home' })
    expect(write({ type: 'unarchiveList', listId: 'team_home' })).toEqual({ ok: true })
    expect(find(lists(), { _id: 'team_home' })?.isActive).toBe(true)

    await goOnline()

    expect(map(t.server.calls, 'method')).toEqual(['archiveList', 'unarchiveList'])
    hydrateFromServer()
    expect(find(lists(), { _id: 'team_home' })?.isActive).toBe(true)
  })

  it('deleteList hides the List offline and sends the delete', async () => {
    openLoaded()

    expect(write({ type: 'deleteList', listId: 'team_home' })).toEqual({ ok: true })
    expect(find(lists(), { _id: 'team_home' })).toBeUndefined()

    await goOnline()

    expect(t.server.callsTo('deleteList')).toEqual([{ teamId: 'team_home' }])
    hydrateFromServer()
    expect(find(lists(), { _id: 'team_home' })).toBeUndefined()
  })
})

describe('Tags', () => {
  it('createTag paints offline and sends the Create id', async () => {
    openLoaded()

    expect(write({ type: 'createTag', teamId: 'team_inbox', title: 'garden', color: 'green' })).toEqual({
      ok: true,
      id: 'create_1',
    })
    expect(map(tags(), 'title')).toContain('garden')

    await goOnline()

    expect(t.server.callsTo('createTag')).toEqual([
      { title: 'garden', teamId: 'team_inbox', color: 'green', createId: 'create_1' },
    ])
    hydrateFromServer()
    expect(map(tags(), 'title').filter((title) => title === 'garden')).toHaveLength(1)
    expect(find(tags(), { title: 'garden' })?._id).toMatch(/^server_tag_/)
  })

  it('editTag paints the new title offline and sends it', async () => {
    openLoaded()

    expect(write({ type: 'editTag', tagId: 'tag_1', patch: { title: 'shopping' } })).toEqual({ ok: true })
    expect(find(tags(), { _id: 'tag_1' })?.title).toBe('shopping')

    await goOnline()

    expect(t.server.callsTo('updateTag')).toEqual([{ tagId: 'tag_1', title: 'shopping' }])
    hydrateFromServer()
    expect(find(tags(), { _id: 'tag_1' })?.title).toBe('shopping')
  })

  it('deleteTag hides the Tag offline and sends the delete', async () => {
    openLoaded()

    expect(write({ type: 'deleteTag', tagId: 'tag_1' })).toEqual({ ok: true })
    expect(find(tags(), { _id: 'tag_1' })).toBeUndefined()

    await goOnline()

    expect(t.server.callsTo('deleteTag')).toEqual([{ tagId: 'tag_1' }])
    hydrateFromServer()
    expect(find(tags(), { _id: 'tag_1' })).toBeUndefined()
  })
})

describe('habits', () => {
  it.each([
    ['pauseHabit', true],
    ['reenableHabit', false],
  ] as const)('%s sends the habit lifecycle write', async (type, paused) => {
    openLoaded()

    expect(write({ type, taskId: 'habit_1' })).toEqual({ ok: true })

    await goOnline()

    expect(t.server.callsTo(type)).toEqual([{ taskId: 'habit_1' }])
    hydrateFromServer()
    expect(opened('habit_1')?.habitPaused).toBe(paused)
  })
})

describe('catchUp', () => {
  it('paints a done decision offline and sends it', async () => {
    openLoaded()

    expect(write({ type: 'catchUp', taskId: 'task_1', decision: 'done', timezone: 'UTC' })).toEqual({ ok: true })
    expect(opened('task_1')?.status).toBe('completed')

    await goOnline()

    expect(t.server.callsTo('applyCatchUp')).toEqual([
      expect.objectContaining({ orgId: 'org_1', taskId: 'task_1', decision: 'done', timezone: 'UTC' }),
    ])
  })
})
