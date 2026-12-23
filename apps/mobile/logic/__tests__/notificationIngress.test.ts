import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  ARCHIVE_ACTION_TOKEN_FIELD,
  DONE_ACTION_TOKEN_FIELD,
  NOTIFICATION_ACTION_ARCHIVE,
  NOTIFICATION_ACTION_DONE,
} from '@karine/types/notification-action'
import {
  applyColdStartNotificationIngress,
  applyNotificationIngressPlan,
  classifyNotificationResponse,
  NOTIFICATION_DEFAULT_ACTION_IDENTIFIER,
  peekColdStartNotificationResponse,
  performNotificationQuickAction,
  resetColdStartNotificationCacheForTests,
  resetNotificationActionDedupeForTests,
  resolveNotificationIngressPlan,
  type NotificationResponseLike,
} from '../notificationIngress'

const createResponse = ({
  actionIdentifier = NOTIFICATION_DEFAULT_ACTION_IDENTIFIER,
  type = 'task_due',
  taskId = 'task_1',
  requestId = 'req-1',
  data = {},
}: {
  actionIdentifier?: string
  type?: string
  taskId?: string
  requestId?: string
  data?: Record<string, unknown>
} = {}): NotificationResponseLike => ({
  actionIdentifier,
  notification: {
    request: {
      identifier: requestId,
      content: {
        data: {
          type,
          taskId,
          ...data,
        },
      },
    },
  },
})

describe('a cold-start Task push', () => {
  beforeEach(() => {
    resetColdStartNotificationCacheForTests()
  })

  it('leaves the open to the next Org entry run when this one was superseded', async () => {
    const getLastNotificationResponseAsync = vi.fn(async () => createResponse())
    const markResumeIntent = vi.fn()
    const openTask = vi.fn()

    await expect(
      applyColdStartNotificationIngress({
        getLastNotificationResponseAsync,
        markResumeIntent,
        openTask,
        isCancelled: () => true,
      }),
    ).resolves.toEqual({ kind: 'ignore' })
    await expect(
      applyColdStartNotificationIngress({ getLastNotificationResponseAsync, markResumeIntent, openTask }),
    ).resolves.toEqual({ kind: 'open-task', taskId: 'task_1' })

    expect(openTask).toHaveBeenCalledTimes(1)
  })
})

describe('classifyNotificationResponse', () => {
  it('classifies default-action task_due with taskId as body-tap', () => {
    expect(classifyNotificationResponse(createResponse())).toEqual({
      kind: 'body-tap',
      taskId: 'task_1',
    })
  })

  it('classifies done and archive with tokens as quick-action', () => {
    expect(
      classifyNotificationResponse(
        createResponse({
          actionIdentifier: NOTIFICATION_ACTION_DONE,
          data: { [DONE_ACTION_TOKEN_FIELD]: ' done-token ' },
        }),
      ),
    ).toEqual({
      kind: 'quick-action',
      action: 'done',
      actionToken: 'done-token',
      requestId: 'req-1',
    })

    expect(
      classifyNotificationResponse(
        createResponse({
          actionIdentifier: NOTIFICATION_ACTION_ARCHIVE,
          data: { [ARCHIVE_ACTION_TOKEN_FIELD]: 'archive-token' },
        }),
      ),
    ).toEqual({
      kind: 'quick-action',
      action: 'archive',
      actionToken: 'archive-token',
      requestId: 'req-1',
    })
  })

  it('ignores missing token, unknown action, empty taskId, and other types', () => {
    expect(
      classifyNotificationResponse(
        createResponse({
          actionIdentifier: NOTIFICATION_ACTION_DONE,
          data: { [DONE_ACTION_TOKEN_FIELD]: '   ' },
        }),
      ),
    ).toEqual({ kind: 'ignore' })

    expect(
      classifyNotificationResponse(
        createResponse({
          actionIdentifier: NOTIFICATION_ACTION_ARCHIVE,
        }),
      ),
    ).toEqual({ kind: 'ignore' })

    expect(classifyNotificationResponse(createResponse({ actionIdentifier: 'snooze' }))).toEqual({
      kind: 'ignore',
    })

    expect(classifyNotificationResponse(createResponse({ taskId: '' }))).toEqual({ kind: 'ignore' })
    expect(classifyNotificationResponse(createResponse({ taskId: '   ' }))).toEqual({ kind: 'ignore' })
    expect(classifyNotificationResponse(createResponse({ type: 'other' }))).toEqual({ kind: 'ignore' })
  })
})

describe('resolveNotificationIngressPlan', () => {
  it('plans a body-tap that always marks resume intent', () => {
    expect(resolveNotificationIngressPlan(createResponse())).toEqual({
      kind: 'body-tap',
      taskId: 'task_1',
      markResumeIntent: true,
    })
  })

  it('plans a quick-action with token and request id', () => {
    expect(
      resolveNotificationIngressPlan(
        createResponse({
          actionIdentifier: NOTIFICATION_ACTION_DONE,
          data: { [DONE_ACTION_TOKEN_FIELD]: 'done-token' },
        }),
      ),
    ).toEqual({
      kind: 'quick-action',
      action: 'done',
      actionToken: 'done-token',
      requestId: 'req-1',
    })
  })

  it('plans ignore for unknown actions and non-task-due default taps', () => {
    expect(resolveNotificationIngressPlan(createResponse({ actionIdentifier: 'snooze' }))).toEqual({
      kind: 'ignore',
    })
    expect(resolveNotificationIngressPlan(createResponse({ type: 'other' }))).toEqual({ kind: 'ignore' })
  })
})

describe('applyNotificationIngressPlan', () => {
  beforeEach(() => {
    resetNotificationActionDedupeForTests()
  })

  it('is a no-op for ignore', async () => {
    const markResumeIntent = vi.fn()
    const openTask = vi.fn()
    const post = vi.fn(async () => undefined)

    await applyNotificationIngressPlan({ kind: 'ignore' }, { markResumeIntent, openTask, post })

    expect(markResumeIntent).not.toHaveBeenCalled()
    expect(openTask).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  it('posts a quick-action through the injected port', async () => {
    const post = vi.fn(async () => undefined)
    const markResumeIntent = vi.fn()
    const openTask = vi.fn()

    await applyNotificationIngressPlan(
      {
        kind: 'quick-action',
        action: 'done',
        actionToken: 'tok_1',
        requestId: 'req-apply',
      },
      { post, markResumeIntent, openTask },
    )

    expect(post).toHaveBeenCalledWith({ actionToken: 'tok_1', action: 'done' })
    expect(markResumeIntent).not.toHaveBeenCalled()
    expect(openTask).not.toHaveBeenCalled()
  })

  it('marks resume intent and opens the task for a body-tap', async () => {
    const markResumeIntent = vi.fn()
    const openTask = vi.fn()

    const opened = await applyNotificationIngressPlan(
      { kind: 'body-tap', taskId: 'task_1', markResumeIntent: true },
      { markResumeIntent, openTask },
    )

    expect(markResumeIntent).toHaveBeenCalledTimes(1)
    expect(openTask).toHaveBeenCalledWith('task_1')
    expect(opened).toBe(true)
  })

  it('marks resume intent without opening when openTask is omitted', async () => {
    const markResumeIntent = vi.fn()

    const opened = await applyNotificationIngressPlan(
      { kind: 'body-tap', taskId: 'task_1', markResumeIntent: true },
      { markResumeIntent },
    )

    expect(markResumeIntent).toHaveBeenCalledTimes(1)
    expect(opened).toBe(false)
  })
})

describe('performNotificationQuickAction', () => {
  beforeEach(() => {
    resetNotificationActionDedupeForTests()
  })

  const classified = {
    kind: 'quick-action' as const,
    action: 'done' as const,
    actionToken: 'tok_1',
    requestId: 'req-done',
  }

  it('posts actionToken and action through the injected port', async () => {
    const post = vi.fn(async () => undefined)
    await performNotificationQuickAction(classified, { post })
    expect(post).toHaveBeenCalledWith({ actionToken: 'tok_1', action: 'done' })
  })

  it('never throws when post throws', async () => {
    const post = vi.fn(async () => {
      throw new Error('network down')
    })
    await expect(performNotificationQuickAction(classified, { post })).resolves.toBeUndefined()
  })

  it('skips a second identical key within 5s and allows it after', async () => {
    const post = vi.fn(async () => undefined)
    let now = 1_000
    const deps = { post, now: () => now }

    await performNotificationQuickAction(classified, deps)
    await performNotificationQuickAction(classified, deps)
    expect(post).toHaveBeenCalledTimes(1)

    now = 5_999
    await performNotificationQuickAction(classified, deps)
    expect(post).toHaveBeenCalledTimes(1)

    now = 6_000
    await performNotificationQuickAction(classified, deps)
    expect(post).toHaveBeenCalledTimes(2)
  })

  it('is silent when post is missing or returns nothing', async () => {
    await expect(performNotificationQuickAction(classified)).resolves.toBeUndefined()
    await expect(
      performNotificationQuickAction({ ...classified, requestId: 'req-empty' }, { post: async () => undefined }),
    ).resolves.toBeUndefined()
  })
})

describe('applyColdStartNotificationIngress', () => {
  beforeEach(() => {
    resetColdStartNotificationCacheForTests()
  })

  it('classifies once: body-tap with markResumeIntent is intent for Org entry', async () => {
    const getLastNotificationResponseAsync = vi.fn(async () => createResponse())
    const markResumeIntent = vi.fn()
    const openTask = vi.fn()

    await expect(
      applyColdStartNotificationIngress({ getLastNotificationResponseAsync, markResumeIntent }),
    ).resolves.toEqual({ kind: 'intent' })

    expect(markResumeIntent).toHaveBeenCalledTimes(1)
    expect(openTask).not.toHaveBeenCalled()
    expect(getLastNotificationResponseAsync).toHaveBeenCalledTimes(1)
  })

  it('classifies once: body-tap with openTask is an open-Task plan', async () => {
    const getLastNotificationResponseAsync = vi.fn(async () => createResponse())
    const markResumeIntent = vi.fn()
    const openTask = vi.fn()

    await expect(
      applyColdStartNotificationIngress({ getLastNotificationResponseAsync, markResumeIntent, openTask }),
    ).resolves.toEqual({ kind: 'open-task', taskId: 'task_1' })

    expect(markResumeIntent).toHaveBeenCalledTimes(1)
    expect(openTask).toHaveBeenCalledWith('task_1')
    expect(getLastNotificationResponseAsync).toHaveBeenCalledTimes(1)
  })

  it('one apply with both ports classifies once, marks intent, and opens the Task', async () => {
    const getLastNotificationResponseAsync = vi.fn(async () => createResponse())
    const markResumeIntent = vi.fn()
    const openTask = vi.fn()

    await expect(
      applyColdStartNotificationIngress({ getLastNotificationResponseAsync, markResumeIntent, openTask }),
    ).resolves.toEqual({ kind: 'open-task', taskId: 'task_1' })

    expect(getLastNotificationResponseAsync).toHaveBeenCalledTimes(1)
    expect(markResumeIntent).toHaveBeenCalledTimes(1)
    expect(openTask).toHaveBeenCalledTimes(1)
    expect(openTask).toHaveBeenCalledWith('task_1')
  })

  it('ignores a quick-action cold start so signed-token POST stays off Org entry', async () => {
    const getLastNotificationResponseAsync = vi.fn(async () =>
      createResponse({
        actionIdentifier: NOTIFICATION_ACTION_DONE,
        data: { [DONE_ACTION_TOKEN_FIELD]: 'done-token' },
      }),
    )
    const markResumeIntent = vi.fn()
    const openTask = vi.fn()

    await expect(
      applyColdStartNotificationIngress({ getLastNotificationResponseAsync, markResumeIntent, openTask }),
    ).resolves.toEqual({ kind: 'ignore' })

    expect(markResumeIntent).not.toHaveBeenCalled()
    expect(openTask).not.toHaveBeenCalled()
    expect(getLastNotificationResponseAsync).toHaveBeenCalledTimes(1)
  })

  it('shares the last response so a quick-action can still be read without skipping resume', async () => {
    const lastResponse = createResponse({
      actionIdentifier: NOTIFICATION_ACTION_ARCHIVE,
      data: { [ARCHIVE_ACTION_TOKEN_FIELD]: 'archive-token' },
    })
    const getLastNotificationResponseAsync = vi.fn(async () => lastResponse)
    const markResumeIntent = vi.fn()

    await expect(
      applyColdStartNotificationIngress({ getLastNotificationResponseAsync, markResumeIntent }),
    ).resolves.toEqual({
      kind: 'ignore',
    })
    await expect(peekColdStartNotificationResponse({ getLastNotificationResponseAsync })).resolves.toEqual(lastResponse)
    expect(resolveNotificationIngressPlan(lastResponse).kind).toBe('quick-action')
    expect(markResumeIntent).not.toHaveBeenCalled()
    expect(getLastNotificationResponseAsync).toHaveBeenCalledTimes(1)
  })
})
