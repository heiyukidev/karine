import { get, includes, trim } from 'lodash'
import {
  ARCHIVE_ACTION_TOKEN_FIELD,
  DONE_ACTION_TOKEN_FIELD,
  NOTIFICATION_ACTION_ARCHIVE,
  NOTIFICATION_ACTION_DONE,
  NOTIFICATION_ACTION_TOKEN_FIELD_BY_ACTION,
  NOTIFICATION_ACTIONS,
  TASK_ACTIONS_CATEGORY,
  type NotificationAction,
} from '@karine/types/notification-action'

export {
  ARCHIVE_ACTION_TOKEN_FIELD,
  DONE_ACTION_TOKEN_FIELD,
  NOTIFICATION_ACTION_ARCHIVE,
  NOTIFICATION_ACTION_DONE,
  TASK_ACTIONS_CATEGORY,
}

export const NOTIFICATION_DEFAULT_ACTION_IDENTIFIER = 'expo.modules.notifications.actions.DEFAULT'

const DEDUPE_TTL_MS = 5000

export type NotificationQuickAction = NotificationAction

export type NotificationResponseLike = {
  actionIdentifier: string
  notification: {
    request: {
      identifier?: string
      content: {
        data?: Record<string, unknown>
      }
    }
  }
}

export type ClassifiedNotificationResponse =
  | {
      kind: 'quick-action'
      action: NotificationQuickAction
      actionToken: string
      requestId: string
    }
  | {
      kind: 'body-tap'
      taskId: string
    }
  | {
      kind: 'ignore'
    }

export type NotificationActionPost = (payload: {
  actionToken: string
  action: NotificationQuickAction
}) => Promise<unknown>

export type PerformNotificationQuickActionDeps = {
  post?: NotificationActionPost
  now?: () => number
}

const recentlyHandledAt = new Map<string, number>()

export const resetNotificationActionDedupeForTests = () => {
  recentlyHandledAt.clear()
}

const readData = (response: NotificationResponseLike): Record<string, unknown> => {
  const data = get(response, ['notification', 'request', 'content', 'data'])
  if (typeof data !== 'object' || data === null) {
    return {}
  }
  return data as Record<string, unknown>
}

const readTrimmedString = (value: unknown): string => (typeof value === 'string' ? trim(value) : '')

export type NotificationIngressPlan =
  | Extract<ClassifiedNotificationResponse, { kind: 'quick-action' | 'ignore' }>
  | {
      kind: 'body-tap'
      taskId: string
      markResumeIntent: true
    }

export const classifyNotificationResponse = (response: NotificationResponseLike): ClassifiedNotificationResponse => {
  const actionIdentifier = response.actionIdentifier
  const data = readData(response)

  if (actionIdentifier === NOTIFICATION_DEFAULT_ACTION_IDENTIFIER) {
    const taskId = readTrimmedString(get(data, 'taskId'))
    if (get(data, 'type') === 'task_due' && taskId !== '') {
      return { kind: 'body-tap', taskId }
    }
    return { kind: 'ignore' }
  }

  if (!includes(NOTIFICATION_ACTIONS, actionIdentifier)) {
    return { kind: 'ignore' }
  }

  const action = actionIdentifier as NotificationQuickAction
  const actionToken = readTrimmedString(get(data, get(NOTIFICATION_ACTION_TOKEN_FIELD_BY_ACTION, action)))
  if (actionToken === '') {
    return { kind: 'ignore' }
  }

  return {
    kind: 'quick-action',
    action,
    actionToken,
    requestId: readTrimmedString(get(response, ['notification', 'request', 'identifier'])),
  }
}

export const resolveNotificationIngressPlan = (response: NotificationResponseLike): NotificationIngressPlan => {
  const classified = classifyNotificationResponse(response)
  if (classified.kind === 'body-tap') {
    return { kind: 'body-tap', taskId: classified.taskId, markResumeIntent: true }
  }
  return classified
}

const actionDedupeKey = (classified: Extract<ClassifiedNotificationResponse, { kind: 'quick-action' }>) =>
  `${classified.requestId}:${classified.action}`

export const performNotificationQuickAction = async (
  classified: Extract<ClassifiedNotificationResponse, { kind: 'quick-action' }>,
  deps: PerformNotificationQuickActionDeps = {},
): Promise<void> => {
  const now = deps.now?.() ?? Date.now()
  const key = actionDedupeKey(classified)
  const lastHandledAt = recentlyHandledAt.get(key)
  if (lastHandledAt !== undefined && now - lastHandledAt < DEDUPE_TTL_MS) {
    return
  }
  recentlyHandledAt.set(key, now)

  try {
    await get(deps, 'post')?.({ actionToken: classified.actionToken, action: classified.action })
  } catch {
    // Silent failure in v1
  }
}

export type ApplyNotificationIngressPlanAdapters = {
  markResumeIntent?: () => void
  openTask?: (taskId: string) => void
  post?: NotificationActionPost
  now?: () => number
}

export const applyNotificationIngressPlan = async (
  plan: NotificationIngressPlan,
  adapters: ApplyNotificationIngressPlanAdapters = {},
): Promise<boolean> => {
  if (plan.kind === 'ignore') {
    return false
  }

  if (plan.kind === 'quick-action') {
    await performNotificationQuickAction(plan, {
      post: get(adapters, 'post'),
      now: get(adapters, 'now'),
    })
    return false
  }

  const markResumeIntent = get(adapters, 'markResumeIntent')
  if (markResumeIntent) {
    markResumeIntent()
  }

  const openTask = get(adapters, 'openTask')
  if (!openTask) {
    return false
  }

  openTask(plan.taskId)
  return true
}

export type ColdStartNotificationDeps = {
  getLastNotificationResponseAsync?: () => Promise<NotificationResponseLike | null>
}

export type ColdStartNotificationIngressResult =
  | { kind: 'ignore' }
  | { kind: 'intent' }
  | { kind: 'open-task'; taskId: string }

export type ApplyColdStartNotificationIngressAdapters = ColdStartNotificationDeps & {
  /** A run of Org entry superseded while it read the last response; it leaves the open to the run after it. */
  isCancelled?: () => boolean
  markResumeIntent?: () => void
  openTask?: (taskId: string) => void
}

let coldStartNotificationPromise: Promise<NotificationResponseLike | null> | null = null
let coldStartOpened = false

export const resetColdStartNotificationCacheForTests = () => {
  coldStartNotificationPromise = null
  coldStartOpened = false
}

const getDefaultLastNotificationResponseAsync = async (): Promise<NotificationResponseLike | null> => {
  const Notifications = await import('expo-notifications')
  return Notifications.getLastNotificationResponseAsync()
}

export const peekColdStartNotificationResponse = (
  deps?: ColdStartNotificationDeps,
): Promise<NotificationResponseLike | null> => {
  if (!coldStartNotificationPromise) {
    const getLast = get(deps, 'getLastNotificationResponseAsync') ?? getDefaultLastNotificationResponseAsync
    coldStartNotificationPromise = getLast()
  }
  return coldStartNotificationPromise
}

export const applyColdStartNotificationIngress = async (
  adapters: ApplyColdStartNotificationIngressAdapters = {},
): Promise<ColdStartNotificationIngressResult> => {
  const response = await peekColdStartNotificationResponse(adapters)
  if (!response || get(adapters, 'isCancelled')?.()) {
    return { kind: 'ignore' }
  }

  const plan = resolveNotificationIngressPlan(response)
  const markResumeIntent = get(adapters, 'markResumeIntent')

  if (plan.kind !== 'body-tap') {
    return { kind: 'ignore' }
  }

  const openTask = coldStartOpened ? undefined : get(adapters, 'openTask')
  if (openTask) {
    coldStartOpened = true
  }

  await applyNotificationIngressPlan(plan, { markResumeIntent, openTask })

  if (coldStartOpened) {
    return { kind: 'open-task', taskId: plan.taskId }
  }
  return { kind: 'intent' }
}
