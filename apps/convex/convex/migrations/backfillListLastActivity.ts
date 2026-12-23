import { forEach } from 'lodash'
import { v } from 'convex/values'
import { internalMutation, type MutationCtx } from '../_generated/server'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'

export const LIST_LAST_ACTIVITY_BACKFILL_KEY = 'backfillListLastActivity_v1'

const PAGE_SIZE = 100

const phaseValidator = v.union(v.literal('tasks'), v.literal('lists'))

export type ListLastActivityBackfillArgs = {
  phase: 'tasks' | 'lists'
  cursor?: string | null
}

const findList = async (ctx: MutationCtx, teamId: string) => {
  try {
    return await ctx.db.get(teamId as Id<'teams'>)
  } catch {
    return null
  }
}

/**
 * Phase `tasks` walks every Task and raises its List's `lastActivityAt` to the Task's latest update. Phase `lists`
 * then gives each List still without one its own creation time. Raising (never lowering) keeps any stamp a live
 * Task write made while the backfill ran.
 */
export const runListLastActivityBackfillPage = async (
  ctx: MutationCtx,
  args: ListLastActivityBackfillArgs,
): Promise<void> => {
  const cursor = args.cursor ?? null

  if (args.phase === 'tasks') {
    const page = await ctx.db.query('tasks').paginate({ numItems: PAGE_SIZE, cursor })
    const latestByList = new Map<string, number>()
    forEach(page.page, (task) => {
      const at = task.updatedAt ?? task._creationTime
      latestByList.set(task.teamId, Math.max(latestByList.get(task.teamId) ?? 0, at))
    })
    for (const [teamId, at] of latestByList) {
      const list = await findList(ctx, teamId)
      if (!list) continue
      if (list.lastActivityAt !== undefined && list.lastActivityAt >= at) continue
      await ctx.db.patch(list._id, { lastActivityAt: at })
    }
    await ctx.scheduler.runAfter(0, internal.migrations.backfillListLastActivity.runPage, {
      phase: page.isDone ? 'lists' : 'tasks',
      cursor: page.isDone ? null : page.continueCursor,
    })
    return
  }

  const page = await ctx.db.query('teams').paginate({ numItems: PAGE_SIZE, cursor })
  for (const list of page.page) {
    if (list.lastActivityAt === undefined) {
      await ctx.db.patch(list._id, { lastActivityAt: list._creationTime })
    }
  }
  if (!page.isDone) {
    await ctx.scheduler.runAfter(0, internal.migrations.backfillListLastActivity.runPage, {
      phase: 'lists',
      cursor: page.continueCursor,
    })
    return
  }

  const existing = await ctx.db
    .query('migrationFlags')
    .withIndex('by_key', (q) => q.eq('key', LIST_LAST_ACTIVITY_BACKFILL_KEY))
    .unique()
  if (existing) {
    await ctx.db.patch(existing._id, { done: true })
  } else {
    await ctx.db.insert('migrationFlags', {
      key: LIST_LAST_ACTIVITY_BACKFILL_KEY,
      done: true,
    })
  }
}

/**
 * One page of List last activity backfill (ADR-0033). Schedules itself until done, then sets migrationFlags.
 *
 * Run once after deploy:
 * `npx convex run migrations/backfillListLastActivity:kickoff`
 */
export const runPage = internalMutation({
  args: { phase: phaseValidator, cursor: v.optional(v.union(v.string(), v.null())) },
  handler: runListLastActivityBackfillPage,
})

export const kickoff = internalMutation({
  args: {},
  handler: async (ctx) => {
    await ctx.scheduler.runAfter(0, internal.migrations.backfillListLastActivity.runPage, {
      phase: 'tasks',
      cursor: null,
    })
  },
})
