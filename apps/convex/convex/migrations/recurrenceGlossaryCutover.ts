import { get, omit } from 'lodash'
import { seriesState } from '@karine/types/series'
import { v } from 'convex/values'
import { internalMutation } from '../_generated/server'
import { internal } from '../_generated/api'
import { fromConvexTask } from '../lib/taskDoc'

export const RECURRENCE_GLOSSARY_CUTOVER_KEY = 'recurrenceGlossaryCutover_v1'

const isKarineOwnedRecurring = (task: unknown) => {
  const state = seriesState(fromConvexTask(task))
  return get(state, 'karineOwned') && get(state, 'recurrenceOn')
}

/**
 * One page of cutover (100 tasks). Schedules itself until done, then sets migrationFlags.
 *
 * Run once after deploy:
 * `npx convex run migrations/recurrenceGlossaryCutover:kickoff`
 *
 * Until kickoff completes, Karine-owned series without habit.trackingStartAt use attach/now
 * as the effective Tracking Start in Catch Up and planning; migration backfills stored values.
 */
export const runPage = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    const migrationTime = Date.now()
    const page = await ctx.db.query('tasks').paginate({
      numItems: 100,
      cursor: args.cursor ?? null,
    })

    for (const doc of page.page) {
      const patch: Record<string, unknown> = {}

      if (doc.status === 'skipped') {
        patch.status = 'archived'
      }

      if (doc.recurrence?.skipBefore !== undefined) {
        patch.recurrence = omit(doc.recurrence, ['skipBefore'])
      }

      if (doc.habit) {
        const habit = doc.habit as { trackingStartAt?: number; isEnabled?: boolean; endedAt?: number }
        const trackingStartAt = habit.trackingStartAt
        if (typeof trackingStartAt === 'number') {
          patch.habit = { trackingStartAt }
        } else if (isKarineOwnedRecurring(doc)) {
          patch.habit = { trackingStartAt: migrationTime }
        } else {
          patch.habit = undefined
        }
      } else if (isKarineOwnedRecurring(doc)) {
        patch.habit = { trackingStartAt: migrationTime }
      }

      if (Object.keys(patch).length > 0) {
        await ctx.db.patch(doc._id, patch as any)
      }
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.migrations.recurrenceGlossaryCutover.runPage, {
        cursor: page.continueCursor,
      })
      return
    }

    const existing = await ctx.db
      .query('migrationFlags')
      .withIndex('by_key', (q) => q.eq('key', RECURRENCE_GLOSSARY_CUTOVER_KEY))
      .unique()
    if (existing) {
      await ctx.db.patch(existing._id, { done: true })
    } else {
      await ctx.db.insert('migrationFlags', {
        key: RECURRENCE_GLOSSARY_CUTOVER_KEY,
        done: true,
      })
    }
  },
})

export const kickoff = internalMutation({
  args: {},
  handler: async (ctx) => {
    await ctx.scheduler.runAfter(0, internal.migrations.recurrenceGlossaryCutover.runPage, { cursor: null })
  },
})
