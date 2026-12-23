import { createConsoleLogger } from '@karine/logger'
import { v } from 'convex/values'
import { chunk, get, map, trim } from 'lodash'
import { internalAction, type ActionCtx } from './_generated/server'
import { internal } from './_generated/api'
import { components } from './_generated/api'
import { PushNotifications } from '@convex-dev/expo-push-notifications'
import { ARCHIVE_ACTION_TOKEN_FIELD, DONE_ACTION_TOKEN_FIELD } from '@karine/types/notification-action'
import { occurrenceWriteArgs } from '@karine/types/series'
import type { HabitReminderSend, ReminderSend } from './lib/reminders'
import { buildTaskEditUrl } from './lib/taskPublicLink'
import { buildTaskDueNotificationPayload } from './lib/taskDueNotificationPayload'
import { isNoPushTokenError, taskDueNotificationDelivery } from './lib/pushDelivery'

const pushNotifications = new PushNotifications(components.pushNotifications)
const NOTIFICATION_BATCH_SIZE = 5

const log = createConsoleLogger({ defaultMeta: { component: 'notifications' } })

export const sendNotificationToUser = internalAction({
  args: {
    userId: v.id('users'),
    title: v.string(),
    body: v.optional(v.string()),
    data: v.optional(v.record(v.string(), v.string())),
  },
  handler: async (ctx, args) => {
    try {
      await pushNotifications.sendPushNotification(ctx, {
        userId: args.userId,
        notification: {
          title: args.title,
          body: args.body ?? '',
          data: args.data ?? {},
          ...taskDueNotificationDelivery(),
        },
      })
    } catch (error) {
      log.warn(`Failed to send notification to user ${args.userId}`, { error })
      return
    }
  },
})

type TaskReminderPush = {
  taskId: string
  title: string
  description?: string
  teamId: string
  ownerId: string
}

const logReminderFailure = (kind: ReminderSend['kind'], reason: unknown) => {
  const logFn = isNoPushTokenError(reason) ? log.warn : log.error
  logFn(`Failed to send ${kind} reminder notification`, { error: reason })
}

const pushTaskReminder = async (ctx: ActionCtx, reminder: TaskReminderPush) => {
  const { orgId, recipients } = await ctx.runQuery(internal.reminderNotify.listRecipients, {
    teamId: reminder.teamId,
    ownerId: reminder.ownerId,
  })
  const writeArgs = occurrenceWriteArgs(reminder.taskId)
  const slot = get(writeArgs, 'slot')
  const taskUrl = orgId ? buildTaskEditUrl(orgId, reminder.taskId) : ''
  const body = (reminder.description && reminder.description.slice(0, 60)) || 'Reminder'

  const recipientResults = await Promise.allSettled(
    map(recipients, async (recipient) => {
      const { categoryId, data } = await buildTaskDueNotificationPayload({
        taskId: reminder.taskId,
        userId: recipient.userId,
        tokenTaskId: get(writeArgs, 'baseTaskId'),
        includeArchive: recipient.isOwner,
        ...(slot !== undefined ? { occurrenceDueTime: slot } : {}),
      })
      const missingDone = !get(data, DONE_ACTION_TOKEN_FIELD)
      const missingArchive = recipient.isOwner && !get(data, ARCHIVE_ACTION_TOKEN_FIELD)
      if (missingDone || missingArchive) {
        log.warn('Task reminder notification missing action tokens; set NOTIFICATION_ACTION_TOKEN_SECRET', {
          taskId: reminder.taskId,
          userId: recipient.userId,
        })
      }

      try {
        await pushNotifications.sendPushNotification(ctx, {
          userId: recipient.userId,
          notification: {
            title: reminder.title,
            body,
            categoryId,
            data,
            ...taskDueNotificationDelivery(),
          },
        })
      } catch (error) {
        if (isNoPushTokenError(error)) {
          if (trim(recipient.email) !== '') {
            await ctx.runAction(internal.taskReminderEmail.sendTaskReminderEmail, {
              toEmail: recipient.email,
              taskTitle: reminder.title,
              taskUrl,
            })
          }
          log.warn('Failed to send task reminder notification', { error })
          return
        }
        throw error
      }
    }),
  )
  for (const result of recipientResults) {
    if (result.status === 'rejected') logReminderFailure('task', result.reason)
  }
}

// Habit is not a share target, so only the Owner's devices ring, with no action buttons and no email fallback.
const pushHabitReminder = async (ctx: ActionCtx, reminder: HabitReminderSend) => {
  try {
    await pushNotifications.sendPushNotification(ctx, {
      userId: reminder.ownerId,
      notification: {
        title: reminder.title,
        body: reminder.body,
        data: { habitId: reminder.habitId },
        ...taskDueNotificationDelivery(),
      },
    })
  } catch (error) {
    if (isNoPushTokenError(error)) {
      log.warn('Habit reminder owner has no push token', { habitId: reminder.habitId })
      return
    }
    throw error
  }
}

const pushReminder = async (ctx: ActionCtx, send: ReminderSend) => {
  switch (send.kind) {
    case 'task':
      return await pushTaskReminder(ctx, { ...send, taskId: send.headTaskId })
    case 'habit':
      return await pushHabitReminder(ctx, send)
  }
}

export const sendDueReminders = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const sends: ReminderSend[] = await ctx.runMutation(internal.reminders.claimDueReminders, { nowMs: Date.now() })
    for (const batch of chunk(sends, NOTIFICATION_BATCH_SIZE)) {
      await Promise.all(
        map(batch, (send) => pushReminder(ctx, send).catch((reason) => logReminderFailure(send.kind, reason))),
      )
    }
    return null
  },
})
