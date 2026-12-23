import { internal } from './_generated/api'
import { internalMutation } from './_generated/server'

/** How long an Activity row is kept: it is deleted 90 days after it was made. */
export const ACTIVITY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000

/** Rows one run deletes before it schedules the next, to stay well inside a mutation's write limits. */
const PURGE_BATCH = 256

/** Deletes Activity rows older than `ACTIVITY_RETENTION_MS`, a page at a time; the daily cron starts it. */
export const purgeExpired = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - ACTIVITY_RETENTION_MS
    const batch = await ctx.db
      .query('activity')
      .withIndex('by_creation_time', (q) => q.lt('_creationTime', cutoff))
      .take(PURGE_BATCH)
    for (const row of batch) await ctx.db.delete(row._id)
    if (batch.length === PURGE_BATCH) await ctx.scheduler.runAfter(0, internal.activityRetention.purgeExpired, {})
  },
})
