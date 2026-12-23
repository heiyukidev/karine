import { fromPairs, get, merge } from 'lodash'
import {
  ARCHIVE_ACTION_TOKEN_FIELD,
  DONE_ACTION_TOKEN_FIELD,
  NOTIFICATION_ACTION_ARCHIVE,
  NOTIFICATION_ACTION_DONE,
  TASK_ACTIONS_CATEGORY,
  TASK_DONE_ACTIONS_CATEGORY,
  type NotificationAction,
} from '@karine/types/notification-action'
import { mintNotificationActionToken } from './notificationActionToken'

export type MintTaskDueActionToken = (args: {
  userId: string
  taskId: string
  action: NotificationAction
  occurrenceDueTime?: number
}) => Promise<string | null>

export type BuildTaskDueNotificationPayloadArgs = {
  taskId: string
  userId: string
  tokenTaskId: string
  occurrenceDueTime?: number
  includeArchive?: boolean
  mint?: MintTaskDueActionToken
}

export type TaskDueNotificationPayload = {
  categoryId: string
  data: Record<string, string>
}

export const buildTaskDueNotificationPayload = async (
  args: BuildTaskDueNotificationPayloadArgs,
): Promise<TaskDueNotificationPayload> => {
  const mint = get(args, 'mint') ?? mintNotificationActionToken
  const occurrenceDueTime = get(args, 'occurrenceDueTime')
  const includeArchive = get(args, 'includeArchive', true)
  const mintBase = {
    userId: get(args, 'userId'),
    taskId: get(args, 'tokenTaskId'),
    ...(occurrenceDueTime !== undefined ? { occurrenceDueTime } : {}),
  }

  const baseData = merge(
    {},
    {
      taskId: get(args, 'taskId'),
      type: 'task_due',
    },
    occurrenceDueTime !== undefined ? { occurrenceDueTime: String(occurrenceDueTime) } : {},
  )

  if (includeArchive === false) {
    const doneActionToken = await mint({ ...mintBase, action: NOTIFICATION_ACTION_DONE })
    const data = merge(
      {},
      baseData,
      doneActionToken ? fromPairs([[DONE_ACTION_TOKEN_FIELD, doneActionToken]]) : {},
    ) as Record<string, string>
    return {
      categoryId: TASK_DONE_ACTIONS_CATEGORY,
      data,
    }
  }

  const [doneActionToken, archiveActionToken] = await Promise.all([
    mint({ ...mintBase, action: NOTIFICATION_ACTION_DONE }),
    mint({ ...mintBase, action: NOTIFICATION_ACTION_ARCHIVE }),
  ])

  const data = merge(
    {},
    baseData,
    doneActionToken && archiveActionToken
      ? fromPairs([
          [DONE_ACTION_TOKEN_FIELD, doneActionToken],
          [ARCHIVE_ACTION_TOKEN_FIELD, archiveActionToken],
        ])
      : {},
  ) as Record<string, string>

  return {
    categoryId: TASK_ACTIONS_CATEGORY,
    data,
  }
}
