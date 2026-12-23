import { describe, expect, it, vi } from 'vitest'
import { get } from 'lodash'
import { buildTaskDueNotificationPayload } from './taskDueNotificationPayload'

describe('buildTaskDueNotificationPayload', () => {
  it('returns categoryId and both per-action token fields from minted tokens', async () => {
    const mint = vi.fn(async ({ action }: { action: string }) => (action === 'done' ? 'minted-done' : 'minted-archive'))

    const payload = await buildTaskDueNotificationPayload({
      taskId: 'task_virtual',
      userId: 'user_1',
      tokenTaskId: 'task_head',
      mint,
    })

    expect(payload.categoryId).toBe('task_actions')
    expect(get(payload.data, 'doneActionToken')).toBe('minted-done')
    expect(get(payload.data, 'archiveActionToken')).toBe('minted-archive')
    expect(get(payload.data, 'taskId')).toBe('task_virtual')
    expect(get(payload.data, 'type')).toBe('task_due')
    expect(mint).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user_1', taskId: 'task_head', action: 'done' }),
    )
    expect(mint).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user_1', taskId: 'task_head', action: 'archive' }),
    )
  })

  it('puts occurrenceDueTime on data and on both mint calls', async () => {
    const mint = vi.fn(async ({ action }: { action: string }) => (action === 'done' ? 'minted-done' : 'minted-archive'))

    const payload = await buildTaskDueNotificationPayload({
      taskId: 'task_virtual',
      userId: 'user_1',
      tokenTaskId: 'task_head',
      occurrenceDueTime: 1_700_000_000_000,
      mint,
    })

    expect(get(payload.data, 'occurrenceDueTime')).toBe('1700000000000')
    expect(mint).toHaveBeenCalledWith(expect.objectContaining({ occurrenceDueTime: 1_700_000_000_000, action: 'done' }))
    expect(mint).toHaveBeenCalledWith(
      expect.objectContaining({ occurrenceDueTime: 1_700_000_000_000, action: 'archive' }),
    )
  })

  it('omits token fields when mint cannot produce both tokens', async () => {
    const mint = vi.fn(async () => null)

    const payload = await buildTaskDueNotificationPayload({
      taskId: 'task_1',
      userId: 'user_1',
      tokenTaskId: 'task_1',
      mint,
    })

    expect(payload.categoryId).toBe('task_actions')
    expect(get(payload.data, 'taskId')).toBe('task_1')
    expect(payload.data).not.toHaveProperty('doneActionToken')
    expect(payload.data).not.toHaveProperty('archiveActionToken')
  })

  it('includeArchive true matches the default Done+Archive category', async () => {
    const mint = vi.fn(async ({ action }: { action: string }) => (action === 'done' ? 'minted-done' : 'minted-archive'))

    const payload = await buildTaskDueNotificationPayload({
      taskId: 'task_1',
      userId: 'owner_1',
      tokenTaskId: 'task_1',
      includeArchive: true,
      mint,
    })

    expect(payload.categoryId).toBe('task_actions')
    expect(get(payload.data, 'doneActionToken')).toBe('minted-done')
    expect(get(payload.data, 'archiveActionToken')).toBe('minted-archive')
  })

  it('includeArchive false mints Done only, omits archive, and uses the Done-only category', async () => {
    const mint = vi.fn(async ({ action }: { action: string }) => (action === 'done' ? 'minted-done' : 'minted-archive'))

    const payload = await buildTaskDueNotificationPayload({
      taskId: 'task_1',
      userId: 'member_1',
      tokenTaskId: 'task_1',
      includeArchive: false,
      mint,
    })

    expect(payload.categoryId).toBe('task_done_actions')
    expect(get(payload.data, 'doneActionToken')).toBe('minted-done')
    expect(payload.data).not.toHaveProperty('archiveActionToken')
    expect(mint).toHaveBeenCalledTimes(1)
    expect(mint).toHaveBeenCalledWith(expect.objectContaining({ userId: 'member_1', action: 'done' }))
  })

  it('includeArchive false attaches Done when mint succeeds even without Archive', async () => {
    const mint = vi.fn(async () => 'minted-done')

    const payload = await buildTaskDueNotificationPayload({
      taskId: 'task_1',
      userId: 'member_1',
      tokenTaskId: 'task_1',
      includeArchive: false,
      mint,
    })

    expect(get(payload.data, 'doneActionToken')).toBe('minted-done')
    expect(payload.data).not.toHaveProperty('archiveActionToken')
  })
})
