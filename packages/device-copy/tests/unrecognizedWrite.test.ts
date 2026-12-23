/**
 * An outbox row whose action this build does not know (left by another build, or a bad
 * migration) settles as Refused. It must never stop the drain for the writes behind it. A habit
 * undo or restore row, which older builds left, is dropped instead.
 */
import { map } from 'lodash'
import { afterEach, describe, expect, it } from 'vitest'

import type { TaskLane } from '../index'
import { openTestDeviceCopy, type TestDeviceCopy } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const inbox: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } }

let t: TestDeviceCopy
afterEach(() => t.close())

const insertOutboxRow = (row: {
  id: string
  targetKind: string
  targetId: string
  action: string
  createdAt: number
}) => {
  t.sql.runSync(
    `INSERT INTO pending_writes
      (id, user_id, org_id, target_kind, target_id, action, payload, created_at, status, payload_version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0)`,
    [row.id, who.userId, who.orgId, row.targetKind, row.targetId, row.action, '{}', row.createdAt],
  )
}

describe('an outbox row with an unknown action', () => {
  it('settles as Refused and the writes behind it still drain', async () => {
    t = openTestDeviceCopy()
    t.server.seedList({ _id: 'team_inbox', orgId: 'org_1', name: 'Inbox', isDeletable: false })
    t.server.seedTask({ _id: 'task_1', id: 'task_1', title: 'Buy milk', teamId: 'team_inbox', status: 'active' })
    const scoped = t.copy.scope(who)
    scoped.hydrate({ lane: inbox, loadedAt: t.clock.now(), tasks: t.server.tasks(), lists: t.server.lists() })
    insertOutboxRow({
      id: 'pending:teleport:task_1:1',
      targetKind: 'task',
      targetId: 'task_1',
      action: 'teleport',
      createdAt: t.clock.now() - 60_000,
    })
    t.clock.advance(1_000)
    scoped.write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })

    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(map(t.server.calls, 'method')).toEqual(['createTask'])
    expect(scoped.refusals.list()).toEqual([
      expect.objectContaining({
        writeId: 'pending:teleport:task_1:1',
        intent: { type: 'unrecognized', action: 'teleport', targetKind: 'task', targetId: 'task_1' },
      }),
    ])
  })
})

describe('a habit undo or restore row from an older build', () => {
  it('is dropped without a send or a refusal', async () => {
    t = openTestDeviceCopy()
    t.server.seedTask({ _id: 'habit_1', id: 'habit_1', title: 'Stretch', teamId: 'team_inbox', status: 'active' })
    const scoped = t.copy.scope(who)
    scoped.hydrate({ lane: inbox, loadedAt: t.clock.now(), tasks: t.server.tasks() })
    insertOutboxRow({ id: 'pending:undo', targetKind: 'task', targetId: 'habit_1', action: 'habitUndo', createdAt: 1 })
    insertOutboxRow({
      id: 'pending:restore',
      targetKind: 'task',
      targetId: 'habit_1',
      action: 'habitRestore',
      createdAt: 2,
    })

    t.copy.hold(who.userId)
    t.server.setOnline(true)
    await t.copy.whenIdle()

    expect(t.server.calls).toEqual([])
    expect(scoped.refusals.list()).toEqual([])
    expect(t.sql.getAllSync('SELECT id FROM pending_writes', [])).toEqual([])
  })
})
