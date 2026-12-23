/**
 * What a live load replaces on the Device copy: only the rows its query covers. Other Lists,
 * the Shared Inbox lane, unaccepted Create ids, and what Pending writes painted all stay. The org
 * shell loads the whole org this way.
 */
import { find, get, map, sortBy } from 'lodash'
import { afterEach, describe, expect, it } from 'vitest'

import type { TaskLane, WriteIntent } from '../index'
import { openTestDeviceCopy, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const listLane = (teamId: string): TaskLane => ({
  dataSource: 'listForCurrentUser',
  query: { orgId: 'org_1', teamIds: [teamId] },
})
const inbox = listLane('team_inbox')
const allActive: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', status: 'active' } }
const sharedInbox: TaskLane = { dataSource: 'sharedInbox', query: { status: 'active' } }

let t: TestDeviceCopy
afterEach(() => t.close())

const scoped = () => t.copy.scope(who)
const idsIn = (lane: TaskLane) => sortBy(map(scoped().watch({ type: 'tasks', lane }).get().tasks, 'id'))
const hydrate = (lane: TaskLane, tasks: unknown[]) => {
  scoped().hydrate({ lane, loadedAt: t.clock.now(), tasks })
  t.clock.advance(1_000)
}
const write = (intent: WriteIntent) => {
  const result = scoped().write(intent)
  t.clock.advance(1_000)
  return result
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
const sharedRow = (id: string, title: string) => taskRow(id, title, { teamId: 'team_foreign', ownerId: 'user_b' })

const open = () => {
  t = openTestDeviceCopy()
}

describe('a load of one List', () => {
  it('keeps the tasks on another List', () => {
    open()
    hydrate(allActive, [taskRow('task_inbox', 'Inbox task'), taskRow('task_other', 'Other', { teamId: 'team_other' })])

    hydrate(inbox, [taskRow('task_new', 'New inbox')])

    expect(idsIn(inbox)).toEqual(['task_new'])
    expect(idsIn(listLane('team_other'))).toEqual(['task_other'])
  })
})

describe('an empty answer for a lane', () => {
  it('is the whole answer: it drops the server Tasks it covers and keeps unaccepted Create ids', () => {
    open()
    hydrate(allActive, [
      taskRow('task_backlog', 'test backlog', { teamId: 'team_backlog' }),
      taskRow('task_sidebar', 'test sidebar', { teamId: 'team_sidebar' }),
      taskRow('task_done', 'Done one', { status: 'completed' }),
    ])
    const created = write({ type: 'createTask', create: { title: 'Local milk', teamId: 'team_inbox' } })

    // Convex answers a caller it cannot name with []. The caller must not lay that over the copy.
    hydrate(allActive, [])

    expect(idsIn(allActive)).toEqual([get(created, 'id')])
    expect(idsIn({ dataSource: 'listForCurrentUser', query: { orgId: 'org_1', status: 'completed' } })).toEqual([
      'task_done',
    ])
  })
})

describe('the Shared Inbox lane', () => {
  it('holds its rows apart from the ordinary lists', () => {
    open()
    hydrate(inbox, [taskRow('task_team', 'Team task')])

    hydrate(sharedInbox, [sharedRow('task_shared', 'Shared one')])

    expect(idsIn(sharedInbox)).toEqual(['task_shared'])
    expect(idsIn(inbox)).toEqual(['task_team'])
  })

  it('survives an ordinary load that covers every active Task', () => {
    open()
    hydrate(sharedInbox, [sharedRow('task_shared', 'Shared one')])

    hydrate(allActive, [taskRow('task_today', 'Today task')])

    expect(idsIn(sharedInbox)).toEqual(['task_shared'])
  })

  it('is replaced whole by the next Shared Inbox load', () => {
    open()
    hydrate(sharedInbox, [sharedRow('task_old', 'Old shared'), sharedRow('task_gone', 'Gone')])
    hydrate(inbox, [taskRow('task_team', 'Team task')])

    hydrate(sharedInbox, [sharedRow('task_new', 'New shared')])

    expect(idsIn(sharedInbox)).toEqual(['task_new'])
    expect(idsIn(inbox)).toEqual(['task_team'])
  })

  it('keeps an unaccepted Create id when it loads', () => {
    open()
    t.server.seedList({ _id: 'team_inbox', orgId: 'org_1', name: 'Inbox', isDeletable: false })
    scoped().hydrate({ lane: inbox, loadedAt: t.clock.now(), tasks: [], lists: t.server.lists() })
    const created = write({ type: 'createTask', create: { title: 'Local milk', teamId: 'team_inbox' } })

    hydrate(sharedInbox, [sharedRow('task_shared', 'Shared one')])

    expect(idsIn(inbox)).toEqual([get(created, 'id')])
  })
})

describe('a Catch Up decision across a load', () => {
  it('keeps the new due time of a pending Today decision', () => {
    open()
    const overdue = taskRow('task_overdue', 'Overdue', { dueTime: 1_600_000_000_000 })
    hydrate(inbox, [overdue])
    write({
      type: 'catchUp',
      taskId: 'task_overdue',
      decision: 'do',
      timezone: 'UTC',
      startOfTodayMs: 1_700_000_000_000,
    })

    hydrate(inbox, [overdue])

    expect(
      get(find(scoped().watch({ type: 'tasks', lane: inbox }).get().tasks, { id: 'task_overdue' }), 'dueTime'),
    ).toBe(1_700_000_000_000)
  })

  it('drops a Refused done once the server row loads again', async () => {
    open()
    hydrate(inbox, [taskRow('task_overdue', 'Overdue')])
    write({ type: 'catchUp', taskId: 'task_overdue', decision: 'done', timezone: 'UTC' })
    t.server.refuseNext('applyCatchUp')
    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()
    t.server.setOnline(false)

    hydrate(inbox, [taskRow('task_overdue', 'Overdue')])

    expect(find(scoped().watch({ type: 'tasks', lane: inbox }).get().tasks, { id: 'task_overdue' })?.status).toBe(
      'active',
    )
  })
})

describe('the org-shell load of every Task, List and Tag in the org', () => {
  const wholeOrg: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1' } }
  const statusLane = (status: 'completed' | 'archived'): TaskLane => ({
    dataSource: 'listForCurrentUser',
    query: { orgId: 'org_1', status },
  })
  /** A List screen reads the List's active tasks. */
  const listScreen = (teamId: string): TaskLane => ({
    dataSource: 'listForCurrentUser',
    query: { teamIds: [teamId], status: 'active' },
  })
  const inboxList = { _id: 'team_inbox', id: 'team_inbox', name: 'Inbox', orgId: 'org_1', isDeletable: false }

  it('puts the tasks of Lists never opened as screens onto the copy', () => {
    open()
    scoped().hydrate({
      lane: wholeOrg,
      loadedAt: t.clock.now(),
      tasks: [
        taskRow('task_inbox', 'Inbox active'),
        taskRow('task_other', 'Other active', { teamId: 'team_other' }),
        taskRow('task_done', 'Other done', { teamId: 'team_other', status: 'completed' }),
        taskRow('task_arch', 'Inbox archived', { status: 'archived' }),
      ],
      lists: [inboxList, { _id: 'team_other', id: 'team_other', name: 'Other', orgId: 'org_1', isDeletable: true }],
      tags: [{ _id: 'tag_1', id: 'tag_1', title: 'Work', teamId: 'team_inbox', status: 'active' }],
    })

    expect(idsIn(listScreen('team_inbox'))).toEqual(['task_inbox'])
    expect(idsIn(listScreen('team_other'))).toEqual(['task_other'])
    expect(idsIn(statusLane('completed'))).toEqual(['task_done'])
    expect(idsIn(statusLane('archived'))).toEqual(['task_arch'])
    expect(sortBy(map(scoped().watch({ type: 'lists' }).get(), '_id'))).toEqual(['team_inbox', 'team_other'])
    expect(map(scoped().watch({ type: 'tags' }).get(), '_id')).toEqual(['tag_1'])
  })

  it('keeps an unaccepted Create id on a List the load does not name', () => {
    open()
    hydrate(wholeOrg, [])
    const created = write({ type: 'createTask', create: { title: 'Local other', teamId: 'team_other' } })

    scoped().hydrate({
      lane: wholeOrg,
      loadedAt: t.clock.now(),
      tasks: [taskRow('task_server', 'Server milk')],
      lists: [inboxList],
      tags: [],
    })

    expect(idsIn(listScreen('team_other'))).toEqual([get(created, 'id')])
    expect(idsIn(listScreen('team_inbox'))).toEqual(['task_server'])
  })

  it('leaves the Shared Inbox lane alone', () => {
    open()
    hydrate(sharedInbox, [sharedRow('task_shared', 'Shared one')])

    hydrate(wholeOrg, [taskRow('task_team', 'Team')])

    expect(idsIn(sharedInbox)).toEqual(['task_shared'])
    expect(idsIn(listScreen('team_inbox'))).toEqual(['task_team'])
  })
})

describe('a Series across a load', () => {
  const SLOT = 1_700_000_000_000
  const NEXT = SLOT + 86_400_000
  const recurrence = { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, rootTaskId: 'series_root' }
  const root = taskRow('series_root', 'Stretch', { dueTime: SLOT, recurrence })
  const card = taskRow(`series_root::${SLOT}`, 'Stretch', {
    dueTime: SLOT,
    originalOccurrenceDueTime: SLOT,
    recurrence,
  })
  const plain = taskRow('task_plain', 'Buy milk')

  it("keeps an unaccepted Create id beside a live Series root, and shows the Series' next cards", () => {
    open()
    const created = write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })
    hydrate(inbox, [root, plain])

    expect(idsIn(inbox)).toEqual(
      expect.arrayContaining([created.ok ? created.id : '', 'series_root', `series_root::${NEXT}`, 'task_plain']),
    )
  })

  it('rebuilds the Series from a loaded Virtual card, and does not keep the card as a row', () => {
    open()
    hydrate(inbox, [card, plain])

    expect(idsIn(inbox)).toEqual(expect.arrayContaining([card.id, `series_root::${NEXT}`, 'task_plain']))

    write({ type: 'completeTask', taskId: card.id, occurrenceDueTime: SLOT })

    expect(idsIn(inbox)).not.toContain(card.id)
  })

  it('leaves out the Virtual card of a completed occurrence, on a lane that hides completed Tasks', () => {
    open()
    const completed = taskRow('occ_1', 'Stretch', {
      status: 'completed',
      dueTime: NEXT,
      originalOccurrenceDueTime: NEXT,
      completedAt: NEXT + 100,
      recurrence,
    })
    hydrate(allActive, [root, completed])

    expect(idsIn(allActive)).not.toContain('occ_1')
    expect(idsIn(allActive)).not.toContain(`series_root::${NEXT}`)
    expect(idsIn(allActive)).toContain(`series_root::${NEXT + 86_400_000}`)
  })
})
