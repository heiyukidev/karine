/**
 * Push wire contract for Task due notification quick actions.
 * Shared by Convex send and mobile ingress. No crypto.
 */

export const TASK_ACTIONS_CATEGORY = 'task_actions'
export const TASK_DONE_ACTIONS_CATEGORY = 'task_done_actions'

export const NOTIFICATION_ACTION_DONE = 'done'
export const NOTIFICATION_ACTION_ARCHIVE = 'archive'

export const NOTIFICATION_ACTIONS = [NOTIFICATION_ACTION_DONE, NOTIFICATION_ACTION_ARCHIVE] as const

export type NotificationAction = (typeof NOTIFICATION_ACTIONS)[number]

export const DONE_ACTION_TOKEN_FIELD = 'doneActionToken'
export const ARCHIVE_ACTION_TOKEN_FIELD = 'archiveActionToken'

export const NOTIFICATION_ACTION_TOKEN_FIELD_BY_ACTION = {
  [NOTIFICATION_ACTION_DONE]: DONE_ACTION_TOKEN_FIELD,
  [NOTIFICATION_ACTION_ARCHIVE]: ARCHIVE_ACTION_TOKEN_FIELD,
} as const
