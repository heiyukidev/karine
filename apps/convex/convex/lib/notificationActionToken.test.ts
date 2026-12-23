import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mintNotificationActionToken, verifyNotificationActionToken } from './notificationActionToken'

const TEST_SECRET = 'test-notification-action-secret'

describe('notificationActionToken', () => {
  beforeEach(() => {
    process.env.NOTIFICATION_ACTION_TOKEN_SECRET = TEST_SECRET
  })

  afterEach(() => {
    delete process.env.NOTIFICATION_ACTION_TOKEN_SECRET
  })

  it('mints and verifies a single-action token', async () => {
    const token = await mintNotificationActionToken({
      userId: 'user123',
      taskId: 'task456',
      action: 'done',
    })
    expect(token).toBeTruthy()

    const payload = await verifyNotificationActionToken(token!, 'done')
    expect(payload).toMatchObject({
      userId: 'user123',
      taskId: 'task456',
      allowedActions: ['done'],
    })
    expect(payload!.exp).toBeGreaterThan(Date.now())
  })

  it('includes occurrenceDueTime when provided', async () => {
    const token = await mintNotificationActionToken({
      userId: 'user123',
      taskId: 'task456',
      action: 'archive',
      occurrenceDueTime: 1_700_000_000_000,
    })

    const payload = await verifyNotificationActionToken(token!, 'archive')
    expect(payload?.occurrenceDueTime).toBe(1_700_000_000_000)
  })

  it('rejects tampered tokens', async () => {
    const token = await mintNotificationActionToken({
      userId: 'user123',
      taskId: 'task456',
      action: 'done',
    })
    const tampered = `${token!.slice(0, -4)}xxxx`

    expect(await verifyNotificationActionToken(tampered, 'done')).toBeNull()
  })

  it('rejects cross-action replay', async () => {
    const doneToken = await mintNotificationActionToken({
      userId: 'user123',
      taskId: 'task456',
      action: 'done',
    })

    expect(await verifyNotificationActionToken(doneToken!, 'done')).not.toBeNull()
    expect(await verifyNotificationActionToken(doneToken!, 'archive')).toBeNull()
  })

  it('rejects expired tokens', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const token = await mintNotificationActionToken({
      userId: 'user123',
      taskId: 'task456',
      action: 'done',
    })
    vi.setSystemTime(new Date('2026-01-15T00:00:00Z'))
    expect(await verifyNotificationActionToken(token!, 'done')).toBeNull()
    vi.useRealTimers()
  })

  it('returns null when secret is missing', async () => {
    delete process.env.NOTIFICATION_ACTION_TOKEN_SECRET
    expect(
      await mintNotificationActionToken({
        userId: 'user123',
        taskId: 'task456',
        action: 'done',
      }),
    ).toBeNull()
  })

  it('returns null for malformed token encoding', async () => {
    expect(await verifyNotificationActionToken('not-valid-base64!!!.also-bad', 'done')).toBeNull()
  })

  it('mints virtual occurrence tokens against persisted base task id', async () => {
    const token = await mintNotificationActionToken({
      userId: 'user123',
      taskId: 'rootTask',
      action: 'done',
      occurrenceDueTime: 1_700_000_000_000,
    })

    const payload = await verifyNotificationActionToken(token!, 'done')
    expect(payload).toMatchObject({
      taskId: 'rootTask',
      occurrenceDueTime: 1_700_000_000_000,
    })
  })
})
