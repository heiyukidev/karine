import { ConvexError } from 'convex/values'
import type { MutationCtx } from '../_generated/server'

export const UPLOAD_RATE_LIMIT_PER_HOUR = 200
export const UPLOAD_RATE_WINDOW_MS = 60 * 60 * 1000

export const assertUploadRateLimit = async (ctx: MutationCtx, userId: string): Promise<void> => {
  const now = Date.now()
  const existing = await ctx.db
    .query('uploadRateLimits')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .unique()

  if (!existing) {
    await ctx.db.insert('uploadRateLimits', { userId, windowStartMs: now, uploadCount: 1 })
    return
  }

  if (now - existing.windowStartMs >= UPLOAD_RATE_WINDOW_MS) {
    await ctx.db.patch(existing._id, { windowStartMs: now, uploadCount: 1 })
    return
  }

  if (existing.uploadCount >= UPLOAD_RATE_LIMIT_PER_HOUR) {
    throw new ConvexError({ code: 'UPLOAD_RATE_LIMITED', message: 'Too many uploads. Try again later.' })
  }

  await ctx.db.patch(existing._id, { uploadCount: existing.uploadCount + 1 })
}
