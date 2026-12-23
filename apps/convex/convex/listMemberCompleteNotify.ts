import { compact, get, isEmpty, map, trim } from 'lodash'
import { v } from 'convex/values'
import { PushNotifications } from '@convex-dev/expo-push-notifications'
import { createConsoleLogger } from '@karine/logger'
import { components, internal } from './_generated/api'
import { internalAction, internalQuery } from './_generated/server'
import type { Id } from './_generated/dataModel'
import { resolveListMemberCompleteRecipients } from './lib/listMemberCompleteNotify'
import { buildTaskEditUrl } from './lib/taskPublicLink'
import { getDocById } from './lib/getDocById'

const pushNotifications = new PushNotifications(components.pushNotifications)

const log = createConsoleLogger({ defaultMeta: { component: 'listMemberCompleteNotify' } })

const completeNotifyKind = v.union(v.literal('complete'), v.literal('uncomplete'))

const completeNotifyRecipientRow = v.object({
  userId: v.id('users'),
  email: v.string(),
})

const completeNotifyDelivery = () => ({
  sound: 'default' as const,
  priority: 'high' as const,
  interruptionLevel: 'active' as const,
  channelId: 'task_reminders',
})

const isNoPushTokenError = (reason: unknown) => {
  if (get(reason, 'data.code') === 'NoPushToken') return true
  const message = get(reason, 'message', '')
  return typeof message === 'string' && message.includes('NoPushToken')
}

const completeNotifyBody = (kind: 'complete' | 'uncomplete'): string =>
  kind === 'complete' ? 'Completed' : 'Uncompleted'

export const listCompleteNotifyRecipients = internalQuery({
  args: {
    teamId: v.string(),
    ownerId: v.string(),
    actorUserId: v.string(),
  },
  returns: v.object({
    orgId: v.union(v.string(), v.null()),
    recipients: v.array(completeNotifyRecipientRow),
  }),
  handler: async (ctx, args) => {
    const resolved = await resolveListMemberCompleteRecipients(ctx, args)
    let orgId: string | null = null
    try {
      const team = await getDocById(ctx, 'teams', args.teamId)
      orgId = team?.orgId ?? null
    } catch {
      orgId = null
    }

    const recipients = compact(
      await Promise.all(
        map(resolved, async (row) => {
          try {
            const user = await getDocById(ctx, 'users', row.userId)
            if (!user) return null
            return {
              userId: user._id,
              email: user.email,
            }
          } catch {
            return null
          }
        }),
      ),
    )

    return { orgId, recipients }
  },
})

export const sendListMemberCompleteNotify = internalAction({
  args: {
    teamId: v.string(),
    ownerId: v.string(),
    actorUserId: v.string(),
    taskId: v.string(),
    taskTitle: v.string(),
    kind: completeNotifyKind,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const {
      orgId,
      recipients,
    }: {
      orgId: string | null
      recipients: Array<{ userId: Id<'users'>; email: string }>
    } = await ctx.runQuery(internal.listMemberCompleteNotify.listCompleteNotifyRecipients, {
      teamId: args.teamId,
      ownerId: args.ownerId,
      actorUserId: args.actorUserId,
    })
    if (isEmpty(recipients)) return null

    const taskUrl = orgId ? buildTaskEditUrl(orgId, args.taskId) : ''
    const body = completeNotifyBody(args.kind)

    const recipientResults = await Promise.allSettled(
      map(recipients, async (recipient) => {
        try {
          await pushNotifications.sendPushNotification(ctx, {
            userId: recipient.userId,
            notification: {
              title: args.taskTitle,
              body,
              data: {
                taskId: args.taskId,
                type: 'list_member_complete',
                kind: args.kind,
                taskUrl,
              },
              ...completeNotifyDelivery(),
            },
          })
        } catch (error) {
          if (isNoPushTokenError(error)) {
            if (trim(recipient.email) !== '') {
              await ctx.runAction(internal.listMemberCompleteNotifyEmail.sendListMemberCompleteEmail, {
                toEmail: recipient.email,
                taskTitle: args.taskTitle,
                taskUrl,
                kind: args.kind,
              })
            }
            log.warn('Failed to send list-member complete notification', { error })
            return
          }
          throw error
        }
      }),
    )
    for (const result of recipientResults) {
      if (result.status === 'rejected') {
        const logFn = isNoPushTokenError(result.reason) ? log.warn : log.error
        logFn('Failed to send list-member complete notification', { error: result.reason })
      }
    }

    return null
  },
})
