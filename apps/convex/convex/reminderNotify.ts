import { compact, map } from 'lodash'
import { v } from 'convex/values'
import { internalQuery } from './_generated/server'
import { resolveReminderNotifyRecipients } from './lib/reminderNotify'
import { getDocById } from './lib/getDocById'

const reminderNotifyRecipientRow = v.object({
  userId: v.id('users'),
  email: v.string(),
  isOwner: v.boolean(),
})

export const listRecipients = internalQuery({
  args: {
    teamId: v.string(),
    ownerId: v.string(),
  },
  returns: v.object({
    orgId: v.union(v.string(), v.null()),
    recipients: v.array(reminderNotifyRecipientRow),
  }),
  handler: async (ctx, args) => {
    const resolved = await resolveReminderNotifyRecipients(ctx, args)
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
              isOwner: row.includeArchive,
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
