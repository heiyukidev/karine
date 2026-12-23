import { v } from 'convex/values'
import { internalMutation } from './_generated/server'
import { internal } from './_generated/api'
import { replaceTeamMemberLinksForTeam, TEAM_MEMBER_LINKS_MIGRATION_KEY } from './lib/teamMemberLinks'

/**
 * One page of backfill (100 teams). Schedules itself until done, then sets
 * migrationFlags so reads stop using legacy full-table scans.
 *
 * Run once after deploy (CLI with admin key or Convex dashboard):
 * `npx convex run internal/teamMemberLinksBackfill:kickoff`
 */
export const runPage = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query('teams').paginate({
      numItems: 100,
      cursor: args.cursor ?? null,
    })
    for (const team of page.page) {
      await replaceTeamMemberLinksForTeam(ctx, team._id, team.memberIds, team.ownerIds)
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.teamMemberLinksBackfill.runPage, { cursor: page.continueCursor })
      return
    }

    const existing = await ctx.db
      .query('migrationFlags')
      .withIndex('by_key', (q) => q.eq('key', TEAM_MEMBER_LINKS_MIGRATION_KEY))
      .unique()
    if (existing) {
      await ctx.db.patch(existing._id, { done: true })
    } else {
      await ctx.db.insert('migrationFlags', {
        key: TEAM_MEMBER_LINKS_MIGRATION_KEY,
        done: true,
      })
    }
  },
})

export const kickoff = internalMutation({
  args: {},
  handler: async (ctx) => {
    await ctx.scheduler.runAfter(0, internal.teamMemberLinksBackfill.runPage, { cursor: null })
  },
})
