/**
 * The offline rules the Device copy promises: refusals stay on the row (ADR-0010), hydrates keep
 * what Pending writes painted, Create ids remap with their followers (ADR-0007, ADR-0008), and
 * nothing leaves the phone unless a held User is online.
 */
import { find, map } from 'lodash'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { openDeviceCopy, type TaskLane, type WriteIntent } from '../index'
import { countingIds, openTestDeviceCopy, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const inbox: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } }

let t: TestDeviceCopy
afterEach(() => t.close())

const scoped = () => t.copy.scope(who)
const laneTasks = () => scoped().watch({ type: 'tasks', lane: inbox }).get().tasks
const didNotSave = (targetId: string) => scoped().watch({ type: 'didNotSave', targetId }).get()
const methods = () => map(t.server.calls, 'method')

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

const openLoaded = () => {
  t = openTestDeviceCopy()
  t.server.seedList({ _id: 'team_inbox', orgId: 'org_1', name: 'Inbox', isDeletable: false })
  t.server.seedTask(taskRow('task_1', 'Buy milk'))
  hydrateFromServer()
  t.clock.advance(1_000)
}

const write = (intent: WriteIntent) => {
  const result = scoped().write(intent)
  t.clock.advance(1_000)
  return result
}

describe('a Refused write', () => {
  it('lands in the refusal feed with its intent and leaves a didnt-save mark on the row', async () => {
    openLoaded()
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })
    t.server.refuseNext('updateTask', 'Forbidden')

    await goOnline()

    expect(scoped().refusals.list()).toEqual([
      {
        writeId: expect.any(String),
        targetKind: 'task',
        targetId: 'task_1',
        intent: { type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } },
        createdAt: expect.any(Number),
      },
    ])
    expect(didNotSave('task_1')).toBe(true)
  })

  it('keeps the change on the row after the Device copy reloads (ADR-0010)', async () => {
    openLoaded()
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })
    t.server.refuseNext('updateTask')

    await goOnline()
    hydrateFromServer()

    expect(find(laneTasks(), { id: 'task_1' })?.title).toBe('Buy oat milk')
    expect(didNotSave('task_1')).toBe(true)
  })

  it('leaves the feed once claimed, while the mark stays', async () => {
    openLoaded()
    write({ type: 'completeTask', taskId: 'task_1' })
    t.server.refuseNext('completeTask')
    await goOnline()
    const onChange = vi.fn()
    const stop = scoped().refusals.subscribe(onChange)
    const [event] = scoped().refusals.list()

    scoped().refusals.claim(event!.writeId)

    expect(onChange).toHaveBeenCalled()
    expect(scoped().refusals.list()).toEqual([])
    expect(didNotSave('task_1')).toBe(true)
    stop()
  })

  it('is not sent again on the next pass', async () => {
    openLoaded()
    write({ type: 'completeTask', taskId: 'task_1' })
    t.server.refuseNext('completeTask')
    await goOnline()

    write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })
    await t.copy.whenIdle()

    expect(methods()).toEqual(['completeTask', 'createTask'])
  })

  it('an auth failure waits for the session instead of refusing', async () => {
    openLoaded()
    write({ type: 'completeTask', taskId: 'task_1' })
    t.server.throwNext('completeTask', new Error('Not authenticated'))

    await goOnline()

    expect(scoped().refusals.list()).toEqual([])
    expect(didNotSave('task_1')).toBe(false)
  })
})

describe('hydrate', () => {
  it('keeps an edit the server has not accepted yet', () => {
    openLoaded()
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })

    hydrateFromServer()

    expect(find(laneTasks(), { id: 'task_1' })?.title).toBe('Buy oat milk')
  })

  it('keeps a Create id the server has not accepted yet', () => {
    openLoaded()
    write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })

    hydrateFromServer()

    expect(map(laneTasks(), 'title')).toEqual(expect.arrayContaining(['Buy milk', 'Call mum']))
  })

  it('keeps nothing before a User or an org is known', () => {
    t = openTestDeviceCopy()
    const noUser = t.copy.scope({ userId: '', orgId: 'org_1' })

    noUser.hydrate({ lane: inbox, loadedAt: t.clock.now(), tasks: [taskRow('task_1', 'Buy milk')] })

    expect(noUser.watch({ type: 'tasks', lane: inbox }).get().status).toBe('absent')
  })

  it('reports the lane absent before any load', () => {
    t = openTestDeviceCopy()

    expect(scoped().watch({ type: 'tasks', lane: inbox }).get()).toEqual({
      status: 'absent',
      loadedAt: null,
      tasks: [],
    })
  })
})

describe('a Create id (ADR-0008)', () => {
  it('sends the create first, then each follower retargeted to the server id in order', async () => {
    openLoaded()
    const created = write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })
    const createId = created.ok ? created.id! : ''
    write({ type: 'editTask', taskId: createId, patch: { title: 'Call mum at six' } })
    write({ type: 'completeTask', taskId: createId })

    expect(map(laneTasks(), 'title')).toContain('Call mum at six')

    await goOnline()

    expect(methods()).toEqual(['createTask', 'updateTask', 'completeTask'])
    const [serverTask] = t.server.tasks().filter((row) => row.createId === createId)
    expect(t.server.callsTo('createTask')).toEqual([expect.objectContaining({ title: 'Call mum', createId })])
    expect(t.server.callsTo('updateTask')).toEqual([
      expect.objectContaining({ taskId: serverTask!._id, title: 'Call mum at six' }),
    ])
    expect(t.server.callsTo('completeTask')).toEqual([expect.objectContaining({ taskId: serverTask!._id })])
  })

  it('sends a create that waited for the session again with the same Create id', async () => {
    openLoaded()
    write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })
    t.server.throwNext('createTask', new Error('Not authenticated'))
    await goOnline()
    expect(t.server.tasks().filter((row) => row.title === 'Call mum')).toHaveLength(0)

    t.copy.hold(who.userId)
    await t.copy.whenIdle()

    expect(t.server.callsTo('createTask')).toEqual([
      expect.objectContaining({ createId: 'create_1' }),
      expect.objectContaining({ createId: 'create_1' }),
    ])
    expect(t.server.tasks().filter((row) => row.title === 'Call mum')).toHaveLength(1)
    expect(scoped().refusals.list()).toEqual([])
  })

  it('an edit aimed at a Create id after its create was accepted lands on the server id', async () => {
    openLoaded()
    const created = write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })
    await goOnline()

    write({ type: 'editTask', taskId: created.ok ? created.id! : '', patch: { title: 'Call mum at six' } })
    await t.copy.whenIdle()

    expect(scoped().refusals.list()).toEqual([])
    expect(t.server.tasks().filter((row) => row.title === 'Call mum at six')).toHaveLength(1)
  })

  it('a delete before the create is accepted drops the create and its followers, and sends nothing', async () => {
    openLoaded()
    const created = write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })
    const createId = created.ok ? created.id! : ''
    write({ type: 'editTask', taskId: createId, patch: { title: 'Call mum at six' } })

    expect(write({ type: 'deleteTask', taskId: createId })).toEqual({ ok: true })
    await goOnline()

    expect(t.server.calls).toEqual([])
    expect(map(laneTasks(), 'title')).not.toContain('Call mum at six')
  })

  it('a delete after the create was refused drops it locally and clears the mark', async () => {
    openLoaded()
    const created = write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })
    const createId = created.ok ? created.id! : ''
    t.server.refuseNext('createTask')
    await goOnline()
    expect(didNotSave(createId)).toBe(true)

    expect(write({ type: 'deleteTask', taskId: createId })).toEqual({ ok: true })
    await t.copy.whenIdle()

    expect(methods()).toEqual(['createTask'])
    expect(didNotSave(createId)).toBe(false)
    expect(scoped().refusals.list()).toEqual([])
    expect(map(laneTasks(), 'title')).not.toContain('Call mum')
  })
})

describe('a Create id a screen still holds after its create was accepted', () => {
  const acceptedTask = async (title = 'Call mum') => {
    openLoaded()
    const created = write({ type: 'createTask', create: { title, teamId: 'team_inbox' } })
    await goOnline()
    const createId = created.ok ? created.id! : ''
    const serverId = find(t.server.tasks(), { createId })!._id as string
    return { createId, serverId }
  }

  it('completes the server Task', async () => {
    const { createId, serverId } = await acceptedTask()

    write({ type: 'completeTask', taskId: createId })
    await t.copy.whenIdle()

    expect(t.server.callsTo('completeTask')).toEqual([expect.objectContaining({ taskId: serverId })])
    expect(find(t.server.tasks(), { _id: serverId })).toMatchObject({ status: 'completed' })
    expect(scoped().refusals.list()).toEqual([])
  })

  it('completes a Virtual card of the server Series', async () => {
    openLoaded()
    const slot = 1_700_006_400_000
    const created = write({
      type: 'createTask',
      create: {
        title: 'Stretch',
        teamId: 'team_inbox',
        recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
      },
    })
    await goOnline()
    const createId = created.ok ? created.id! : ''
    const serverId = find(t.server.tasks(), { createId })!._id as string

    write({ type: 'completeTask', taskId: `${createId}::${slot}`, occurrenceDueTime: slot })
    await t.copy.whenIdle()

    expect(t.server.callsTo('completeTask')).toEqual([
      expect.objectContaining({ taskId: serverId, occurrenceDueTime: slot }),
    ])
  })

  it('marks the row the Create id became when a write to it is refused', async () => {
    const { createId, serverId } = await acceptedTask()
    t.server.refuseNext('completeTask')

    write({ type: 'completeTask', taskId: createId })
    await t.copy.whenIdle()

    expect(didNotSave(createId)).toBe(true)
    expect(didNotSave(serverId)).toBe(true)
  })

  it('deletes the server Task', async () => {
    const { createId, serverId } = await acceptedTask()

    expect(write({ type: 'deleteTask', taskId: createId })).toEqual({ ok: true })
    await t.copy.whenIdle()

    expect(t.server.callsTo('deleteTask')).toEqual([expect.objectContaining({ taskId: serverId })])
    expect(find(t.server.tasks(), { _id: serverId })).toBeUndefined()
    expect(scoped().refusals.list()).toEqual([])
  })

  it('shows the edit on the server row before it is sent', async () => {
    const { createId, serverId } = await acceptedTask()
    t.server.setOnline(false)

    write({ type: 'editTask', taskId: createId, patch: { title: 'Call mum at six' } })

    expect(find(laneTasks(), { id: serverId })).toMatchObject({ title: 'Call mum at six' })
    expect(map(laneTasks(), 'id')).not.toContain(createId)
  })

  it('opens the server row, with its Pending writes, when watched by the Create id', async () => {
    const { createId, serverId } = await acceptedTask()
    t.server.setOnline(false)
    const opened = scoped().watch({ type: 'task', taskId: createId })

    write({ type: 'editTask', taskId: createId, patch: { title: 'Call mum at six' } })

    expect(opened.get()).toMatchObject({ _id: serverId, title: 'Call mum at six' })
  })

  it('still lands on the server id after the Device copy is opened again', async () => {
    const { createId, serverId } = await acceptedTask()
    // A new object over the same database opens a new store, as a restart does.
    const reopened = openDeviceCopy({ sql: { ...t.sql }, server: t.server, clock: t.clock, ids: countingIds('again') })
    reopened.hold(who.userId)

    reopened.scope(who).write({ type: 'editTask', taskId: createId, patch: { title: 'Call mum at six' } })
    await reopened.whenIdle()

    expect(t.server.callsTo('updateTask')).toEqual([expect.objectContaining({ taskId: serverId })])
    expect(reopened.scope(who).refusals.list()).toEqual([])
  })

  it('opens a Device copy saved before accepted Create ids were kept', async () => {
    const { createId } = await acceptedTask()
    t.sql.execSync('DROP TABLE accepted_creates')

    const reopened = openDeviceCopy({ sql: { ...t.sql }, server: t.server, clock: t.clock, ids: countingIds('again') })

    expect(reopened.scope(who).write({ type: 'completeTask', taskId: createId })).toEqual({ ok: true })
  })

  it('is not resolved for another org or another User', async () => {
    const { createId } = await acceptedTask()
    t.server.setOnline(false)

    t.copy.scope({ userId: 'user_a', orgId: 'org_2' }).write({ type: 'completeTask', taskId: createId })
    t.copy.scope({ userId: 'user_b', orgId: 'org_1' }).write({ type: 'archiveTask', taskId: createId })
    t.server.setOnline(true)
    await t.copy.whenIdle()
    t.copy.hold('user_b')
    await t.copy.whenIdle()

    expect(t.server.callsTo('completeTask')).toEqual([expect.objectContaining({ taskId: createId })])
    expect(t.server.callsTo('archiveTask')).toEqual([expect.objectContaining({ taskId: createId })])
  })

  it('is kept for 30 days after accept', async () => {
    const { createId, serverId } = await acceptedTask()
    t.clock.advance(31 * 24 * 60 * 60 * 1000)

    write({ type: 'completeTask', taskId: createId })
    await t.copy.whenIdle()

    expect(t.server.callsTo('completeTask')).toEqual([expect.objectContaining({ taskId: createId })])
    expect(find(t.server.tasks(), { _id: serverId })).toMatchObject({ status: 'active' })
  })

  it('edits the server List, and captures a Task into it', async () => {
    openLoaded()
    const created = write({ type: 'createList', name: 'Garden' })
    await goOnline()
    const listCreateId = created.ok ? created.id! : ''
    const listId = find(t.server.lists(), { createId: listCreateId })!._id as string

    write({ type: 'editList', listId: listCreateId, patch: { name: 'Back garden' } })
    write({ type: 'createTask', create: { title: 'Mow', teamId: listCreateId } })
    write({ type: 'createTask', create: { title: 'Weed' }, baselineTeamId: listCreateId })
    await t.copy.whenIdle()

    expect(t.server.callsTo('updateList')).toEqual([expect.objectContaining({ teamId: listId, name: 'Back garden' })])
    expect(t.server.callsTo('createTask')).toEqual([
      expect.objectContaining({ title: 'Mow', teamId: listId }),
      expect.objectContaining({ title: 'Weed', teamId: listId }),
    ])
    expect(scoped().refusals.list()).toEqual([])
  })

  it('edits the server Tag, and tags a Task with it', async () => {
    openLoaded()
    const created = write({ type: 'createTag', teamId: 'team_inbox', title: 'garden' })
    await goOnline()
    const tagCreateId = created.ok ? created.id! : ''
    const tagId = find(t.server.tags(), { createId: tagCreateId })!._id as string

    write({ type: 'editTag', tagId: tagCreateId, patch: { color: 'green' } })
    write({ type: 'editTask', taskId: 'task_1', patch: { tagIds: [tagCreateId] } })
    await t.copy.whenIdle()

    expect(t.server.callsTo('updateTag')).toEqual([expect.objectContaining({ tagId, color: 'green' })])
    expect(t.server.callsTo('updateTask')).toEqual([expect.objectContaining({ taskId: 'task_1', tagIds: [tagId] })])
    expect(scoped().refusals.list()).toEqual([])
  })

  it('leaves a Tag its create matched by title unchanged, and still tags a Task with it (ADR-0011)', async () => {
    openLoaded()
    t.server.seedTag({ _id: 'tag_garden', title: 'garden', color: 'blue', teamId: 'team_inbox', status: 'active' })
    const created = write({ type: 'createTag', teamId: 'team_inbox', title: 'garden' })
    await goOnline()
    const tagCreateId = created.ok ? created.id! : ''

    expect(write({ type: 'editTag', tagId: tagCreateId, patch: { color: 'green' } })).toEqual({ ok: true })
    write({ type: 'editTask', taskId: 'task_1', patch: { tagIds: [tagCreateId] } })
    await t.copy.whenIdle()

    expect(t.server.callsTo('updateTag')).toEqual([])
    expect(find(t.server.tags(), { _id: 'tag_garden' })).toMatchObject({ color: 'blue' })
    expect(t.server.callsTo('updateTask')).toEqual([
      expect.objectContaining({ taskId: 'task_1', tagIds: ['tag_garden'] }),
    ])
  })
})

describe('the outbox', () => {
  it('stays on the phone while offline, even when held', async () => {
    openLoaded()
    write({ type: 'completeTask', taskId: 'task_1' })

    t.copy.hold(who.userId)
    await t.copy.whenIdle()

    expect(t.server.calls).toEqual([])
  })

  it('stays on the phone while online with no held User, then drains on hold', async () => {
    openLoaded()
    t.server.setOnline(true)
    write({ type: 'completeTask', taskId: 'task_1' })
    await t.copy.whenIdle()
    expect(t.server.calls).toEqual([])

    t.copy.hold(who.userId)
    await t.copy.whenIdle()

    expect(methods()).toEqual(['completeTask'])
  })

  it('stays on the phone after the hold is released', async () => {
    openLoaded()
    t.server.setOnline(true)
    const held = t.copy.hold(who.userId)
    held.release()

    write({ type: 'completeTask', taskId: 'task_1' })
    await t.copy.whenIdle()

    expect(t.server.calls).toEqual([])
  })

  it('drains only the held User', async () => {
    openLoaded()
    write({ type: 'completeTask', taskId: 'task_1' })

    t.copy.hold('user_b')
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(t.server.calls).toEqual([])
  })
})

describe('Series occurrences', () => {
  it('sends both occurrences completed offline, not only the last', async () => {
    openLoaded()
    const monday = 1_700_006_400_000
    const tuesday = monday + 86_400_000
    t.server.seedTask(
      taskRow('series_root', 'Stretch', { recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true } }),
    )
    hydrateFromServer()

    write({ type: 'completeTask', taskId: `series_root::${monday}`, occurrenceDueTime: monday })
    write({ type: 'completeTask', taskId: `series_root::${tuesday}`, occurrenceDueTime: tuesday })
    await goOnline()

    expect(t.server.callsTo('completeTask')).toEqual([
      expect.objectContaining({ taskId: 'series_root', occurrenceDueTime: monday }),
      expect.objectContaining({ taskId: 'series_root', occurrenceDueTime: tuesday }),
    ])
  })
})

describe('the session', () => {
  it('remembers the last org per User and forgets the no-session open on sign-out', () => {
    t = openTestDeviceCopy()

    t.copy.session.rememberOrg({ userId: 'user_a', orgId: 'org_1', inboxTeamId: 'team_inbox' })

    expect(t.copy.session.lastOrg('user_a')).toEqual(
      expect.objectContaining({ userId: 'user_a', orgId: 'org_1', inboxTeamId: 'team_inbox' }),
    )
    expect(t.copy.session.lastUser()).toEqual(expect.objectContaining({ userId: 'user_a' }))

    t.copy.session.signOut()

    expect(t.copy.session.lastUser()).toBeNull()
    expect(t.copy.session.lastOrg('user_a')).toEqual(expect.objectContaining({ orgId: 'org_1' }))
  })

  it('keeps Pending writes across sign-out, and opens with no session again once a User opens an org', async () => {
    openLoaded()
    t.copy.session.rememberOrg({ userId: 'user_a', orgId: 'org_1', inboxTeamId: 'team_inbox' })
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })

    t.copy.session.signOut()
    t.copy.session.rememberOrg({ userId: 'user_a', orgId: 'org_1', inboxTeamId: 'team_inbox' })
    await goOnline()

    expect(t.copy.session.lastUser()).toEqual(expect.objectContaining({ userId: 'user_a' }))
    expect(t.server.callsTo('updateTask')).toEqual([expect.objectContaining({ title: 'Buy oat milk' })])
  })
})

describe('a watch', () => {
  it('returns the same value until the Device copy changes, then notifies and returns a new one', () => {
    openLoaded()
    const watch = scoped().watch({ type: 'tasks', lane: inbox })
    const onChange = vi.fn()
    const stop = watch.subscribe(onChange)
    const before = watch.get()

    expect(watch.get()).toBe(before)

    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })

    expect(onChange).toHaveBeenCalled()
    expect(watch.get()).not.toBe(before)
    expect(find(watch.get().tasks, { id: 'task_1' })?.title).toBe('Buy oat milk')
    stop()
  })

  it("keeps one User's Device copy out of another User's scope", () => {
    openLoaded()
    const otherUser = t.copy.scope({ userId: 'user_b', orgId: 'org_1' })
    const onChange = vi.fn()
    const stop = otherUser.watch({ type: 'tasks', lane: inbox }).subscribe(onChange)

    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })

    expect(otherUser.watch({ type: 'tasks', lane: inbox }).get()).toMatchObject({ status: 'absent', tasks: [] })
    expect(onChange).not.toHaveBeenCalled()
    stop()
  })

  it('does not notify a scope in another org', () => {
    openLoaded()
    const onChange = vi.fn()
    const stop = t.copy.scope({ userId: 'user_a', orgId: 'org_2' }).watch({ type: 'lists' }).subscribe(onChange)

    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })

    expect(onChange).not.toHaveBeenCalled()
    stop()
  })
})

describe('the refusal feed', () => {
  it('wakes when a write is refused, lists only that refusal, and stays quiet for another User', async () => {
    openLoaded()
    const onRefused = vi.fn()
    const onOtherUser = vi.fn()
    const stops = [
      scoped().refusals.subscribe(onRefused),
      t.copy.scope({ userId: 'user_b', orgId: 'org_1' }).refusals.subscribe(onOtherUser),
    ]
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })
    t.server.refuseNext('updateTask')

    await goOnline()

    expect(onRefused).toHaveBeenCalled()
    const refused = scoped().refusals.list()
    expect(map(refused, 'intent.type')).toEqual(['editTask'])

    write({ type: 'completeTask', taskId: 'task_1' })
    await t.copy.whenIdle()

    expect(scoped().refusals.list()).toEqual(refused)
    expect(onOtherUser).not.toHaveBeenCalled()
    for (const stop of stops) stop()
  })

  it('wakes once per refusal, not again on later passes', async () => {
    openLoaded()
    const onChange = vi.fn()
    const stop = scoped().refusals.subscribe(onChange)
    write({ type: 'editTask', taskId: 'task_1', patch: { title: 'Buy oat milk' } })
    t.server.refuseNext('updateTask')
    await goOnline()
    onChange.mockClear()

    t.server.setOnline(false)
    t.server.setOnline(true)
    t.clock.advance(120_000)
    await t.copy.whenIdle()

    expect(onChange).not.toHaveBeenCalled()
    expect(t.server.callsTo('updateTask')).toHaveLength(1)
    stop()
  })

  it("reaches all of the User's orgs for the app-wide Alert, and a claim there clears the org's feed", async () => {
    openLoaded()
    const otherOrg = t.copy.scope({ userId: 'user_a', orgId: 'org_2' })
    t.server.seedTask(taskRow('task_2', 'File taxes', { teamId: 'team_b' }))
    otherOrg.hydrate({
      lane: { dataSource: 'listForCurrentUser', query: { orgId: 'org_2', teamIds: ['team_b'] } },
      loadedAt: t.clock.now(),
      tasks: [t.server.tasks()[1]],
    })
    const userFeed = t.copy.refusals('user_a')
    const onUser = vi.fn()
    const stop = userFeed.subscribe(onUser)
    otherOrg.write({ type: 'editTask', taskId: 'task_2', patch: { title: 'File the taxes' } })
    t.server.refuseNext('updateTask')

    await goOnline()

    expect(onUser).toHaveBeenCalled()
    expect(map(userFeed.list(), 'targetId')).toEqual(['task_2'])
    expect(scoped().refusals.list()).toEqual([])
    expect(map(otherOrg.refusals.list(), 'targetId')).toEqual(['task_2'])

    userFeed.claim(userFeed.list()[0]!.writeId)

    expect(otherOrg.refusals.list()).toEqual([])
    expect(t.copy.refusals('user_b').list()).toEqual([])
    stop()
  })
})
