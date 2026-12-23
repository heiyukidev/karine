import { ConvexError } from 'convex/values'
import type { MutationCtx } from '../_generated/server'

export const CONTACT_INVITE_RATE_LIMIT_PER_HOUR = 20
export const CONTACT_INVITE_RATE_WINDOW_MS = 60 * 60 * 1000

export const assertContactInviteRateLimit = async (ctx: MutationCtx, inviterUserId: string): Promise<void> => {
  const now = Date.now()
  const existing = await ctx.db
    .query('contactInviteRateLimits')
    .withIndex('by_inviterUserId', (q) => q.eq('inviterUserId', inviterUserId))
    .unique()

  if (!existing) {
    await ctx.db.insert('contactInviteRateLimits', {
      inviterUserId,
      windowStartMs: now,
      inviteCount: 1,
    })
    return
  }

  const windowExpired = now - existing.windowStartMs >= CONTACT_INVITE_RATE_WINDOW_MS
  if (windowExpired) {
    await ctx.db.patch(existing._id, {
      windowStartMs: now,
      inviteCount: 1,
    })
    return
  }

  if (existing.inviteCount >= CONTACT_INVITE_RATE_LIMIT_PER_HOUR) {
    throw new ConvexError('Contact invite rate limit exceeded. Try again later.')
  }

  await ctx.db.patch(existing._id, {
    inviteCount: existing.inviteCount + 1,
  })
}
