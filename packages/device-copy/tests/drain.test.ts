/**
 * How the drain sends what the phone holds: a write the server has not answered yet, a write
 * whose file did not upload, a Create that names another unsent Create, a later write over an
 * earlier one, and a server that no longer has the target (ADR-0008, ADR-0010, KAR-43).
 */
import { filter, find, includes, map } from 'lodash'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { TaskLane, WriteIntent } from '../index'
import { openTestDeviceCopy, type ServerMethod, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const inbox: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } }
const notAuthenticated = () => new Error('Uncaught ConvexError: Not authenticated')

let t: TestDeviceCopy
afterEach(() => t.close())

const scoped = () => t.copy.scope(who)
const methods = () => map(t.server.calls, 'method')
const sent = (...only: ServerMethod[]) => filter(methods(), (method) => includes(only, method))
const didNotSave = (targetId: string) => scoped().watch({ type: 'didNotSave', targetId }).get()

const taskRow = (id: string, title: string) => ({
  _id: id,
  id,
  title,
  teamId: 'team_inbox',
  ownerId: 'user_a',
  status: 'active',
  priority: 'Neutral',
  createdAt: 1_600_000_000_000,
})

/** A phone that loaded the Inbox with two tasks, then went offline. */
const open = () => {
  t = openTestDeviceCopy()
  t.server.seedList({ _id: 'team_inbox', orgId: 'org_1', name: 'Inbox', isDeletable: false })
  t.server.seedTask(taskRow('task_1', 'Buy milk'))
  t.server.seedTask(taskRow('task_2', 'Call mum'))
  scoped().hydrate({ lane: inbox, loadedAt: t.clock.now(), tasks: t.server.tasks(), lists: t.server.lists() })
  t.clock.advance(1_000)
}

const write = (intent: WriteIntent) => {
  const result = scoped().write(intent)
  t.clock.advance(1_000)
  return result
}
const createdId = (intent: WriteIntent) => {
  const result = write(intent)
  if (!result.ok || !result.id) throw new Error(`${intent.type} did not commit`)
  return result.id
}

const goOnline = async () => {
  t.copy.hold(who.userId)
  t.server.setOnline(true)
  await t.copy.whenIdle()
}

/** Goes online and returns once the server has the call, which stays unanswered until released. */
const sendAndHold = async (method: ServerMethod) => {
  const inFlight = t.server.holdNext(method)
  t.copy.hold(who.userId)
  t.server.setOnline(true)
  await vi.waitFor(() => expect(t.server.callsTo(method)).toHaveLength(1))
  return inFlight
}

/** Lets a write left waiting come due and drain. */
const nextPass = async () => {
  t.clock.advance(120_000)
  await t.copy.whenIdle()
}

describe('a Create with a file that did not upload', () => {
  const pdf = {
    id: 'file-1',
    uri: 'file:///tmp/note.pdf',
    contentType: 'application/pdf',
    fileName: 'note.pdf',
    sizeBytes: 120,
  }

  it('stays Pending while the writes behind it go, then uploads and creates on a later pass', async () => {
    open()
    write({ type: 'createTask', create: { title: 'Read this', teamId: 'team_inbox' }, stagedAttachments: [pdf] })
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })
    t.server.throwNext('putAttachment', new Error('Network request failed'))

    await goOnline()

    expect(sent('putAttachment', 'createTask', 'updateTask')).toEqual(['putAttachment', 'updateTask'])
    expect(scoped().refusals.list()).toEqual([])

    await nextPass()

    expect(sent('putAttachment', 'createTask', 'updateTask')).toEqual([
      'putAttachment',
      'updateTask',
      'putAttachment',
      'createTask',
    ])
    expect(t.server.callsTo('createTask')).toEqual([
      expect.objectContaining({
        title: 'Read this',
        attachmentStorageIds: [expect.stringMatching(/^server_storage_/)],
      }),
    ])
  })
})

describe('a delete written while its create is on its way', () => {
  it('deletes the server Task once the create is accepted', async () => {
    open()
    const createId = createdId({ type: 'createTask', create: { title: 'Read this', teamId: 'team_inbox' } })
    const inFlight = await sendAndHold('createTask')

    write({ type: 'deleteTask', taskId: createId })
    inFlight.release()
    await t.copy.whenIdle()

    expect(methods()).toEqual(['createTask', 'deleteTask'])
    expect(t.server.callsTo('deleteTask')).toEqual([
      expect.objectContaining({ taskId: expect.stringMatching(/^server_task_/) }),
    ])
    expect(t.server.tasks()).toHaveLength(2)
  })

  it('waits with the create for the session, then deletes the server Task', async () => {
    open()
    const createId = createdId({ type: 'createTask', create: { title: 'Read this', teamId: 'team_inbox' } })
    // The delete wakes one more pass at once, so the session stays missing for two sends.
    t.server.throwNext('createTask', notAuthenticated())
    t.server.throwNext('createTask', notAuthenticated())
    const inFlight = await sendAndHold('createTask')

    write({ type: 'deleteTask', taskId: createId })
    inFlight.release()
    await t.copy.whenIdle()

    expect(methods()).toEqual(['createTask', 'createTask'])
    expect(scoped().refusals.list()).toEqual([])

    await nextPass()

    expect(methods()).toEqual(['createTask', 'createTask', 'createTask', 'deleteTask'])
    expect(t.server.callsTo('deleteTask')).toEqual([
      expect.objectContaining({ taskId: expect.stringMatching(/^server_task_/) }),
    ])
    expect(t.server.tasks()).toHaveLength(2)
  })

  it('is dropped unsent when the server refuses the create', async () => {
    open()
    const createId = createdId({ type: 'createTask', create: { title: 'Read this', teamId: 'team_inbox' } })
    t.server.refuseNext('createTask')
    const inFlight = await sendAndHold('createTask')

    write({ type: 'deleteTask', taskId: createId })
    inFlight.release()
    await t.copy.whenIdle()
    await nextPass()

    expect(methods()).toEqual(['createTask'])
    expect(map(scoped().refusals.list(), 'intent.type')).toEqual(['createTask'])
  })
})

describe('an edit written while its create is on its way', () => {
  it('is sent to the server Task once the create is accepted', async () => {
    open()
    const createId = createdId({ type: 'createTask', create: { title: 'Read this', teamId: 'team_inbox' } })
    const inFlight = await sendAndHold('createTask')

    write({ type: 'editTask', taskId: createId, patch: { title: 'Read this first' } })
    inFlight.release()
    await t.copy.whenIdle()

    expect(methods()).toEqual(['createTask', 'updateTask'])
    expect(t.server.callsTo('updateTask')).toEqual([
      expect.objectContaining({ taskId: expect.stringMatching(/^server_task_/), title: 'Read this first' }),
    ])
  })
})

describe('an edit written while an earlier edit of the same Task is on its way', () => {
  it('is sent after the server accepts the earlier one', async () => {
    open()
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })
    const inFlight = await sendAndHold('updateTask')

    write({ type: 'editTask', taskId: 'task_1', patch: { description: 'The big carton' } })
    inFlight.release()
    await t.copy.whenIdle()

    expect(t.server.callsTo('updateTask')).toEqual([
      expect.objectContaining({ taskId: 'task_1', title: 'Buy oat milk' }),
      expect.objectContaining({ taskId: 'task_1', description: 'The big carton' }),
    ])
    expect(find(t.server.tasks(), { _id: 'task_1' })).toMatchObject({
      title: 'Buy oat milk',
      description: 'The big carton',
    })
  })
})

describe('a Create that names an unsent List or Tag', () => {
  it('waits for the List create, then lands on the server List', async () => {
    open()
    const listId = createdId({ type: 'createList', name: 'Errands' })
    write({ type: 'createTask', create: { title: 'Buy stamps', teamId: listId } })
    t.server.throwNext('createList', notAuthenticated())

    await goOnline()

    expect(methods()).toEqual(['createList'])

    await nextPass()

    expect(methods()).toEqual(['createList', 'createList', 'createTask'])
    const serverListId = find(t.server.lists(), { name: 'Errands' })?._id ?? ''
    expect(t.server.callsTo('createTask')).toEqual([
      expect.objectContaining({ title: 'Buy stamps', teamId: serverListId }),
    ])
    const errandsScreen: TaskLane = {
      dataSource: 'listForCurrentUser',
      query: { teamIds: [serverListId], status: 'active' },
    }
    expect(map(scoped().watch({ type: 'tasks', lane: errandsScreen }).get().tasks, 'title')).toEqual(['Buy stamps'])
  })

  it('waits for the Tag create, then carries the server Tag', async () => {
    open()
    const tagId = createdId({ type: 'createTag', teamId: 'team_inbox', title: 'errands' })
    write({ type: 'createTask', create: { title: 'Buy stamps', teamId: 'team_inbox', tagIds: [tagId] } })
    t.server.throwNext('createTag', notAuthenticated())

    await goOnline()

    expect(methods()).toEqual(['createTag'])

    await nextPass()

    expect(methods()).toEqual(['createTag', 'createTag', 'createTask'])
    expect(t.server.callsTo('createTask')).toEqual([
      expect.objectContaining({ tagIds: [expect.stringMatching(/^server_tag_/)] }),
    ])
  })
})

describe('a created Tag whose title the server already has', () => {
  const gardenTag = { _id: 'tag_garden', title: 'garden', color: 'green', teamId: 'team_inbox', status: 'active' }

  it('becomes that Tag, and an edit aimed at the unsent one is dropped unsent', async () => {
    open()
    t.server.seedTag(gardenTag)
    const tagId = createdId({ type: 'createTag', teamId: 'team_inbox', title: 'garden' })
    write({ type: 'editTag', tagId, patch: { color: 'red' } })

    await goOnline()

    expect(methods()).toEqual(['createTag'])
    expect(map(scoped().watch({ type: 'tags' }).get(), '_id')).toEqual(['tag_garden'])
    expect(scoped().refusals.list()).toEqual([])
  })

  it('drops an archive and a delete written while the create was on its way', async () => {
    open()
    t.server.seedTag(gardenTag)
    const tagId = createdId({ type: 'createTag', teamId: 'team_inbox', title: 'garden' })
    const inFlight = await sendAndHold('createTag')

    write({ type: 'editTag', tagId, patch: { status: 'archived' } })
    write({ type: 'deleteTag', tagId })
    inFlight.release()
    await t.copy.whenIdle()
    await nextPass()

    expect(methods()).toEqual(['createTag'])
    expect(t.server.tags()).toEqual([gardenTag])
    expect(scoped().refusals.list()).toEqual([])
  })
})

describe('the later of two unsent writes to one Task (KAR-43)', () => {
  it('a delete after edits sends only the delete', async () => {
    open()
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })
    write({ type: 'deleteTask', taskId: 'task_1' })

    await goOnline()

    expect(methods()).toEqual(['deleteTask'])
  })

  it('an edit after a delete sends only the edit', async () => {
    open()
    write({ type: 'deleteTask', taskId: 'task_1' })
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })

    await goOnline()

    expect(methods()).toEqual(['updateTask'])
    expect(find(t.server.tasks(), { _id: 'task_1' })).toMatchObject({ title: 'Buy oat milk' })
  })
})

describe('a target the server no longer has', () => {
  it('a delete counts as done', async () => {
    open()
    t.server.seedTag({ _id: 'tag_old', title: 'old', teamId: 'team_inbox', status: 'active' })
    t.server.seedList({ _id: 'team_old', orgId: 'org_1', name: 'Old', isDeletable: true })
    scoped().hydrate({
      lane: inbox,
      loadedAt: t.clock.now(),
      tasks: t.server.tasks(),
      lists: t.server.lists(),
      tags: t.server.tags(),
    })
    write({ type: 'deleteTask', taskId: 'task_1' })
    write({ type: 'deleteList', listId: 'team_old' })
    write({ type: 'deleteTag', tagId: 'tag_old' })
    await t.server.deleteTask({ taskId: 'task_1' })
    await t.server.deleteList({ teamId: 'team_old' })
    await t.server.deleteTag({ tagId: 'tag_old' })
    t.server.calls.length = 0

    await goOnline()

    expect(methods()).toEqual(['deleteTask', 'deleteList', 'deleteTag'])
    expect(scoped().refusals.list()).toEqual([])
    expect(didNotSave('task_1')).toBe(false)
  })

  it('a complete is Refused', async () => {
    open()
    write({ type: 'completeTask', taskId: 'task_1' })
    await t.server.deleteTask({ taskId: 'task_1' })
    t.server.calls.length = 0

    await goOnline()

    expect(map(scoped().refusals.list(), 'intent.type')).toEqual(['completeTask'])
    expect(didNotSave('task_1')).toBe(true)
  })
})
