import { v } from 'convex/values'
import { internalMutation } from '../_generated/server'
import { internal } from '../_generated/api'
import { ensureTaskImageUploadRecord } from '../lib/taskImageAccess'

export const TASK_IMAGE_UPLOADS_MIGRATION_KEY = 'backfillTaskImageUploads_v1'

/**
 * One page of backfill (100 tasks). Schedules itself until done, then sets
 * migrationFlags.
 *
 * Run once after deploy:
 * `npx convex run migrations/backfillTaskImageUploads:kickoff`
 */
export const runPage = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query('tasks').paginate({
      numItems: 100,
      cursor: args.cursor ?? null,
    })
    for (const doc of page.page) {
      await ensureTaskImageUploadRecord(ctx, doc)
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.migrations.backfillTaskImageUploads.runPage, {
        cursor: page.continueCursor,
      })
      return
    }

    const existing = await ctx.db
      .query('migrationFlags')
      .withIndex('by_key', (q) => q.eq('key', TASK_IMAGE_UPLOADS_MIGRATION_KEY))
      .unique()
    if (existing) {
      await ctx.db.patch(existing._id, { done: true })
    } else {
      await ctx.db.insert('migrationFlags', {
        key: TASK_IMAGE_UPLOADS_MIGRATION_KEY,
        done: true,
      })
    }
  },
})

export const kickoff = internalMutation({
  args: {},
  handler: async (ctx) => {
    const flag = await ctx.db
      .query('migrationFlags')
      .withIndex('by_key', (q) => q.eq('key', TASK_IMAGE_UPLOADS_MIGRATION_KEY))
      .unique()
    if (flag?.done === true) {
      return
    }
    await ctx.scheduler.runAfter(0, internal.migrations.backfillTaskImageUploads.runPage, { cursor: null })
  },
})
