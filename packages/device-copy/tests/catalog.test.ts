/**
 * The catalog of Lists and Tags a screen shows: the server's rows when it has answered, the
 * Device copy's while it has not, plus unsent Create ids, with Pending edits and deletes on top.
 */
import { filter, find, map } from 'lodash'
import { afterEach, describe, expect, it } from 'vitest'

import type { ListRow, TagRow, TaskLane, WriteIntent } from '../index'
import { openTestDeviceCopy, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const inbox: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } }

let t: TestDeviceCopy
afterEach(() => t.close())

const scoped = () => t.copy.scope(who)
const lists = (live?: readonly ListRow[]) => scoped().watch({ type: 'lists', live }).get()
const tags = (live?: readonly TagRow[]) => scoped().watch({ type: 'tags', live }).get()

const inboxList = { _id: 'team_inbox', orgId: 'org_1', name: 'Inbox', isDeletable: false }
const homeList = {
  _id: 'team_home',
  orgId: 'org_1',
  name: 'Home',
  isDeletable: true,
  pictureUrl: 'https://img.test/home',
}
const workTag = { _id: 'tag_work', title: 'work', color: 'blue', teamId: 'team_inbox', status: 'active' }

const open = (copy: { lists?: unknown[]; tags?: unknown[] } = {}) => {
  t = openTestDeviceCopy()
  scoped().hydrate({ lane: inbox, loadedAt: t.clock.now(), tasks: [], lists: copy.lists ?? [], tags: copy.tags ?? [] })
  t.clock.advance(1_000)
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

describe('Lists', () => {
  it("shows the server's Lists as the server sent them, plus an unsent Create id once", () => {
    open({ lists: [inboxList] })
    const created = write({ type: 'createList', name: 'Garden' })

    const shown = lists([inboxList, homeList])

    expect(map(shown, '_id')).toEqual(['team_inbox', 'team_home', created.ok ? created.id : ''])
    expect(find(shown, { _id: 'team_home' })).toEqual(homeList)
  })

  it("shows the Device copy's Lists while the server has not answered", () => {
    open({ lists: [inboxList, homeList] })

    expect(map(lists(undefined), 'name').sort()).toEqual(['Home', 'Inbox'])
  })

  it('keeps whether a List is archived while the server has not answered', () => {
    open({ lists: [inboxList, { ...homeList, isActive: false }] })

    expect(find(lists(undefined), { _id: 'team_home' })).toMatchObject({ isActive: false })
  })

  it('is empty when neither the server nor the Device copy has a List', () => {
    open()

    expect(lists(undefined)).toEqual([])
  })

  it("paints a Pending rename over the server's List and hides a Pending delete", () => {
    open({ lists: [inboxList, homeList] })
    write({ type: 'editList', listId: 'team_inbox', patch: { name: 'Mine' } })
    write({ type: 'deleteList', listId: 'team_home' })

    expect(lists([inboxList, homeList])).toEqual([{ ...inboxList, name: 'Mine' }])
  })

  it('keeps a List whose create the server refused, while it is on the Device copy', async () => {
    open()
    write({ type: 'createList', name: 'Garden' })
    t.server.refuseNext('createList')
    await goOnline()

    expect(map(lists([]), 'name')).toEqual(['Garden'])
  })

  it('paints a created List as deletable and sends it once online', async () => {
    open({ lists: [inboxList] })
    const created = write({ type: 'createList', name: 'Garden' })

    expect(find(lists(undefined), { name: 'Garden' })).toMatchObject({
      _id: created.ok ? created.id : '',
      isDeletable: true,
    })

    await goOnline()

    expect(t.server.callsTo('createList')).toEqual([expect.objectContaining({ name: 'Garden', orgId: 'org_1' })])
  })

  it('paints a rename of an unsent List on its Create id', () => {
    open()
    const created = write({ type: 'createList', name: 'Garden' })

    write({ type: 'editList', listId: created.ok ? created.id! : '', patch: { name: 'Allotment' } })

    expect(map(lists([]), 'name')).toEqual(['Allotment'])
  })

  it('leaves an empty name idle', () => {
    open()

    expect(write({ type: 'createList', name: '   ' })).toEqual({ ok: false, reason: 'idle' })
  })

  // Found in KAR-105 and fixed in KAR-106: the remap rewrites the List edit's `listId` through the kind's id paths.
  it('sends an edit aimed at an unsent Create id after the create, at the server id', async () => {
    open()
    const created = write({ type: 'createList', name: 'Garden' })
    write({ type: 'editList', listId: created.ok ? created.id! : '', patch: { name: 'Allotment' } })

    await goOnline()

    expect(map(t.server.calls, 'method')).toEqual(['createList', 'updateList'])
    expect(t.server.callsTo('updateList')).toEqual([
      expect.objectContaining({ teamId: expect.stringMatching(/^server_list_/), name: 'Allotment' }),
    ])
  })

  it('drops a List whose create was refused when it is deleted, and sends nothing', async () => {
    open()
    const created = write({ type: 'createList', name: 'Garden' })
    t.server.refuseNext('createList')
    await goOnline()

    write({ type: 'deleteList', listId: created.ok ? created.id! : '' })
    await t.copy.whenIdle()

    expect(lists([])).toEqual([])
    expect(map(t.server.calls, 'method')).toEqual(['createList'])
  })
})

describe('Tags', () => {
  it("shows the server's Tags plus an unsent Create id once", () => {
    open({ tags: [workTag] })
    const created = write({ type: 'createTag', teamId: 'team_inbox', title: 'garden', color: 'green' })

    expect(map(tags([workTag]), '_id')).toEqual(['tag_work', created.ok ? created.id : ''])
  })

  it('sends a created Tag with its List and color once online', async () => {
    open({ lists: [inboxList] })
    write({ type: 'createTag', teamId: 'team_inbox', title: 'garden', color: 'green' })

    await goOnline()

    expect(t.server.callsTo('createTag')).toEqual([
      expect.objectContaining({ teamId: 'team_inbox', title: 'garden', color: 'green' }),
    ])
  })

  it("shows the Device copy's Tags while the server has not answered", () => {
    open({ lists: [inboxList], tags: [workTag] })

    expect(map(tags(undefined), 'title')).toEqual(['work'])
  })

  it("paints a Pending edit over the server's Tag and hides a Pending delete", () => {
    const homeTag = { ...workTag, _id: 'tag_home', title: 'home' }
    open({ tags: [workTag, homeTag] })
    write({ type: 'editTag', tagId: 'tag_work', patch: { title: 'office', color: 'red' } })
    write({ type: 'deleteTag', tagId: 'tag_home' })

    expect(tags([workTag, homeTag])).toEqual([{ ...workTag, title: 'office', color: 'red' }])
  })

  it('merges two unsent edits of one Tag into one send', async () => {
    open({ tags: [workTag] })
    write({ type: 'editTag', tagId: 'tag_work', patch: { title: 'office' } })
    write({ type: 'editTag', tagId: 'tag_work', patch: { color: 'red' } })

    await goOnline()

    expect(t.server.callsTo('updateTag')).toEqual([
      expect.objectContaining({ tagId: 'tag_work', title: 'office', color: 'red' }),
    ])
  })

  // Found in KAR-105 and fixed in KAR-106: as for Lists, the Tag edit's `tagId` is rewritten on accept.
  it('sends an edit aimed at an unsent Create id after the create, at the server id', async () => {
    open()
    const created = write({ type: 'createTag', teamId: 'team_inbox', title: 'garden' })
    write({ type: 'editTag', tagId: created.ok ? created.id! : '', patch: { color: 'red' } })

    await goOnline()

    expect(map(t.server.calls, 'method')).toEqual(['createTag', 'updateTag'])
    expect(t.server.callsTo('updateTag')).toEqual([
      expect.objectContaining({ tagId: expect.stringMatching(/^server_tag_/), color: 'red' }),
    ])
  })

  it('blocks a Tag with no List', () => {
    open()

    expect(write({ type: 'createTag', teamId: '', title: 'garden' })).toMatchObject({ ok: false })
  })

  it('hides a Tag deleted before its create was sent', async () => {
    open()
    const created = write({ type: 'createTag', teamId: 'team_inbox', title: 'garden' })

    write({ type: 'deleteTag', tagId: created.ok ? created.id! : '' })

    expect(filter(tags([]), { title: 'garden' })).toEqual([])
  })
})

describe('a List or Tag change the server refused (ADR-0010)', () => {
  const didNotSave = (targetId: string, orgId = who.orgId) =>
    t.copy.scope({ userId: who.userId, orgId }).watch({ type: 'didNotSave', targetId }).get()

  it("leaves a didn't-save mark on that List or Tag in its org only, while an unsent change stays quiet", async () => {
    open({ lists: [inboxList, homeList], tags: [workTag] })
    write({ type: 'editList', listId: 'team_home', patch: { name: 'House' } })
    write({ type: 'editTag', tagId: 'tag_work', patch: { title: 'office' } })
    expect([didNotSave('team_home'), didNotSave('tag_work')]).toEqual([false, false])
    t.server.refuseNext('updateList')
    t.server.refuseNext('updateTag')

    await goOnline()

    expect([didNotSave('team_home'), didNotSave('tag_work')]).toEqual([true, true])
    expect([didNotSave('team_home', 'org_2'), didNotSave('tag_work', 'org_2')]).toEqual([false, false])
  })
})

describe('A Task captured into an unsent List or Tag', () => {
  it("is sent after them, naming the List and Tag by the server's ids", async () => {
    open({ lists: [inboxList] })
    const list = write({ type: 'createList', name: 'Garden' })
    const listId = list.ok ? list.id! : ''
    const tag = write({ type: 'createTag', teamId: listId, title: 'seeds' })
    const tagId = tag.ok ? tag.id! : ''
    write({ type: 'createTask', create: { title: 'Plant beans', teamId: listId, tagIds: [tagId] } })

    await goOnline()

    expect(map(t.server.calls, 'method')).toEqual(['createList', 'createTag', 'createTask'])
    expect(t.server.callsTo('createTag')).toEqual([expect.objectContaining({ teamId: 'server_list_1' })])
    expect(t.server.callsTo('createTask')).toEqual([
      expect.objectContaining({ teamId: 'server_list_1', tagIds: ['server_tag_2'] }),
    ])
  })

  it('waits while the server refuses the List, rather than sending the Task with the phone id', async () => {
    open({ lists: [inboxList] })
    const list = write({ type: 'createList', name: 'Garden' })
    const listId = list.ok ? list.id! : ''
    write({ type: 'createTask', create: { title: 'Plant beans', teamId: listId } })
    t.server.refuseNext('createList')

    await goOnline()

    expect(map(t.server.calls, 'method')).toEqual(['createList'])
    expect(t.sql.getAllSync('SELECT target_kind, status FROM pending_writes ORDER BY created_at ASC', [])).toEqual([
      { target_kind: 'list', status: 'refused' },
      { target_kind: 'task', status: 'pending' },
    ])
  })
})

describe('A Task moved to an unsent List', () => {
  it("is sent after the List, naming it by the server's id", async () => {
    const task = { _id: 'task_1', id: 'task_1', title: 'Buy milk', teamId: 'team_inbox', status: 'active' }
    t = openTestDeviceCopy()
    t.server.seedTask(task)
    scoped().hydrate({ lane: inbox, loadedAt: t.clock.now(), tasks: [task], lists: [inboxList] })
    t.clock.advance(1_000)
    const list = write({ type: 'createList', name: 'Garden' })
    write({ type: 'editTask', taskId: 'task_1', patch: { teamId: list.ok ? list.id! : '' } })

    await goOnline()

    expect(map(t.server.calls, 'method')).toEqual(['createList', 'updateTask'])
    expect(t.server.callsTo('updateTask')).toEqual([{ taskId: 'task_1', teamId: 'server_list_1' }])
  })
})
