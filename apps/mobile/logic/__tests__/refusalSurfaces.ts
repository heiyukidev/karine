import type { WriteIntent } from '@karine/device-copy'
import { openTestDeviceCopy, type ServerMethod, type TestDeviceCopy } from '@karine/device-copy/testing'

const who = { userId: 'user_a', orgId: 'org_1' }

const taskRow = (id: string, teamId = 'team_inbox') => ({
  _id: id,
  id,
  title: id,
  teamId,
  ownerId: 'user_a',
  status: 'active',
  dueTime: 1_600_000_000_000,
})

export type RefusalFixture = TestDeviceCopy & {
  /** The User in org_1, or in `orgId`. */
  scoped: (orgId?: string) => ReturnType<TestDeviceCopy['copy']['scope']>
  /** Writes while offline with the server set to refuse `method`, then drains. org_1 unless `orgId` says otherwise. */
  refuse: (intent: WriteIntent, method: ServerMethod, orgId?: string) => Promise<void>
  /** Writes while offline, then drains: the server accepts it. */
  accept: (intent: WriteIntent) => Promise<void>
}

/**
 * A held Device copy whose org_1 Inbox holds `taskIds` and whose org_2 Inbox holds `other_1`,
 * with helpers that make the server refuse or accept a write.
 */
export const openRefusalFixture = (taskIds: string[] = ['task_1', 'task_2', 'task_3']): RefusalFixture => {
  const t = openTestDeviceCopy()
  const scoped = (orgId = who.orgId) => t.copy.scope({ userId: who.userId, orgId })
  for (const id of taskIds) t.server.seedTask(taskRow(id))
  scoped().hydrate({
    lane: { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } },
    loadedAt: t.clock.now(),
    tasks: t.server.tasks(),
  })
  const other = taskRow('other_1', 'team_other')
  t.server.seedTask(other)
  scoped('org_2').hydrate({
    lane: { dataSource: 'listForCurrentUser', query: { orgId: 'org_2', teamIds: ['team_other'] } },
    loadedAt: t.clock.now(),
    tasks: [other],
  })
  t.copy.hold(who.userId)

  const send = async (intent: WriteIntent, orgId?: string) => {
    t.clock.advance(1_000)
    if (!scoped(orgId).write(intent).ok) throw new Error(`The Device copy refused ${intent.type} up front`)
    t.server.setOnline(true)
    await t.copy.whenIdle()
    t.server.setOnline(false)
  }

  return {
    ...t,
    scoped,
    refuse: async (intent, method, orgId) => {
      t.server.refuseNext(method)
      await send(intent, orgId)
    },
    accept: (intent) => send(intent),
  }
}
