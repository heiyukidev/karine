/**
 * When the Task screen shows its loading state. The opened row comes from the Device copy's
 * task watch on its test ports, as the screen reads it.
 */
import { openTestDeviceCopy, type TestDeviceCopy } from '@karine/device-copy/testing'
import { afterEach, describe, expect, it } from 'vitest'

import { isOpenedTaskLoading } from '../openedTask'

let t: TestDeviceCopy
afterEach(() => t.close())

const row = { _id: 'task_1', id: 'task_1', title: 'Buy milk', teamId: 'team_inbox', status: 'active' }

/** What the screen reads for `taskId` with the server's answer `live`, over a copy holding `tasks`. */
const loading = (taskId: string, live: unknown, tasks: unknown[] = []) => {
  t = openTestDeviceCopy()
  const scoped = t.copy.scope({ userId: 'user_a', orgId: 'org_1' })
  scoped.hydrate({
    lane: { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: ['team_inbox'] } },
    loadedAt: t.clock.now(),
    tasks,
  })
  const raw = scoped.watch({ type: 'task', taskId, live }).get()
  return isOpenedTaskLoading({ baseTaskId: taskId || undefined, live, raw })
}

describe('the opened Task', () => {
  it('waits while the server has not answered and the Device copy has no row', () => {
    expect(loading('task_1', undefined)).toBe(true)
  })

  it('stops waiting when the server answers it has no row', () => {
    expect(loading('task_1', null)).toBe(false)
  })

  it("shows the server's row", () => {
    expect(loading('task_1', row)).toBe(false)
  })

  it('shows the Device copy row offline, before the server answers', () => {
    expect(loading('task_1', undefined, [row])).toBe(false)
  })

  it('does not wait with no Task id', () => {
    expect(loading('', undefined)).toBe(false)
  })
})
