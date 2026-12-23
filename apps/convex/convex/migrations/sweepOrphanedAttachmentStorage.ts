import { v } from 'convex/values'

import { internal } from '../_generated/api'
import { internalMutation } from '../_generated/server'
import { isAttachmentStorageReferenced, releaseAttachmentStorageIfUnreferenced } from '../lib/attachmentStorageRelease'

/** Uploads younger than this may still be on their way to a task. */
export const ORPHAN_SWEEP_MIN_AGE_MS = 24 * 60 * 60 * 1000
const PAGE_SIZE = 50

const totalsValidator = v.object({
  scanned: v.number(),
  orphaned: v.number(),
  orphanedBytes: v.number(),
  skippedYoung: v.number(),
})

/**
 * Sweeps files no task or attachment holds: removed attachments, deleted tasks, and
 * uploads that never reached one. `tasks.generateUploadUrl` is the only writer. The daily
 * cron runs it for real.
 *
 * Dry run first, it only logs what it would delete:
 * `npx convex run migrations/sweepOrphanedAttachmentStorage:kickoff`
 * Then delete for real:
 * `npx convex run migrations/sweepOrphanedAttachmentStorage:kickoff '{"dryRun":false}'`
 * Totals are in the logs as `sweepOrphanedAttachmentStorage done`.
 */
export const runPage = internalMutation({
  args: {
    cursor: v.union(v.string(), v.null()),
    dryRun: v.boolean(),
    startedAt: v.number(),
    totals: totalsValidator,
  },
  returns: v.null(),
  handler: async (ctx, { cursor, dryRun, startedAt, totals }) => {
    const page = await ctx.db.system.query('_storage').paginate({ numItems: PAGE_SIZE, cursor })
    const next = { ...totals, scanned: totals.scanned + page.page.length }

    for (const file of page.page) {
      if (startedAt - file._creationTime < ORPHAN_SWEEP_MIN_AGE_MS) {
        next.skippedYoung += 1
        continue
      }
      const orphaned = dryRun
        ? !(await isAttachmentStorageReferenced(ctx, file._id))
        : await releaseAttachmentStorageIfUnreferenced(ctx, file._id)
      if (orphaned) {
        next.orphaned += 1
        next.orphanedBytes += file.size
      }
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.migrations.sweepOrphanedAttachmentStorage.runPage, {
        cursor: page.continueCursor,
        dryRun,
        startedAt,
        totals: next,
      })
      return null
    }

    console.log('sweepOrphanedAttachmentStorage done', { dryRun, ...next })
    return null
  },
})

export const kickoff = internalMutation({
  args: { dryRun: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { dryRun }) => {
    await ctx.scheduler.runAfter(0, internal.migrations.sweepOrphanedAttachmentStorage.runPage, {
      cursor: null,
      dryRun: dryRun ?? true,
      startedAt: Date.now(),
      totals: { scanned: 0, orphaned: 0, orphanedBytes: 0, skippedYoung: 0 },
    })
    return null
  },
})
