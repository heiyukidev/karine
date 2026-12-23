import { CATCH_UP_DECISION } from '@karine/types/catch-up'
import { ConvexError, v } from 'convex/values'
import { filter, includes, uniq } from 'lodash'
import { mutation, query, internalMutation, type MutationCtx } from './_generated/server'
import { queryAsOfMs } from './lib/asOf'
import { getUserTeamIds, resolveUser } from './lib/auth'
import {
  applyCatchUpDecisionForUser as applyCatchUpDecisionForUserInner,
  loadCatchUpBacklogForUser,
} from './lib/catchUp'
import { scheduleDomainEvent } from './lib/productAnalytics'
import { assertTaskInScope, toolScopeValidator } from './lib/toolScope'

/** Deep Decision entry lives in lib/catchUp; smoke harness keeps importing it under this name. */
export { applyCatchUpDecisionForUser as applyCatchUpDecisionForUserInner } from './lib/catchUp'

export const purgeExpiredCatchUpAttentionRecords = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()
    const batch = await ctx.db
      .query('catchUpAttentionStates')
      .withIndex('by_purgeAfter', (q) => q.lte('purgeAfter', now))
      .take(512)
    for (const row of batch) {
      await ctx.db.delete(row._id)
    }
  },
})

const emptyCatchUpList = (excludedTeamIds: string[] = []) => ({
  overdue: [],
  dueToday: [],
  overdueCount: 0,
  dueTodayCount: 0,
  excludedTeamIds,
})

export const listCatchUpForCurrentUser = query({
  args: { orgId: v.string(), timezone: v.string(), asOfMs: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) {
      return emptyCatchUpList()
    }

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) {
      return emptyCatchUpList()
    }

    return loadCatchUpBacklogForUser(ctx, {
      user,
      orgId: args.orgId,
      timezone: args.timezone,
      nowMs: queryAsOfMs(args.asOfMs),
    })
  },
})

export const applyCatchUpDecisionForCurrentUserHandler = async (
  ctx: MutationCtx,
  args: {
    orgId: string
    decision: string
    taskId: string
    timezone: string
  },
) => {
  const user = await resolveUser(ctx)
  const result = await applyCatchUpDecisionForUserInner(ctx, user, { ...args, nowMs: Date.now() })
  return { ok: result.ok }
}

export const applyCatchUpDecisionForCurrentUser = mutation({
  args: {
    orgId: v.string(),
    decision: v.union(
      v.literal(CATCH_UP_DECISION.do),
      v.literal(CATCH_UP_DECISION.delay),
      v.literal(CATCH_UP_DECISION.done),
      v.literal(CATCH_UP_DECISION.archive),
    ),
    taskId: v.string(),
    timezone: v.string(),
  },
  handler: applyCatchUpDecisionForCurrentUserHandler,
})

export const applyCatchUpDecisionForUser = internalMutation({
  args: {
    userId: v.id('users'),
    orgId: v.string(),
    decision: v.union(
      v.literal(CATCH_UP_DECISION.do),
      v.literal(CATCH_UP_DECISION.delay),
      v.literal(CATCH_UP_DECISION.done),
      v.literal(CATCH_UP_DECISION.archive),
    ),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
    timezone: v.string(),
  },
  returns: v.object({
    ok: v.literal(true),
    isLate: v.boolean(),
    attentionRowId: v.optional(v.id('catchUpAttentionStates')),
    attentionTarget: v.optional(
      v.object({
        attentionTargetKind: v.string(),
        attentionTargetId: v.string(),
      }),
    ),
    archivedTaskId: v.optional(v.string()),
    dueTimeUnchanged: v.optional(v.boolean()),
  }),
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return applyCatchUpDecisionForUserInner(ctx, user, {
      orgId: args.orgId,
      decision: args.decision,
      taskId: args.taskId,
      timezone: args.timezone,
      nowMs: Date.now(),
    })
  },
})

export const updateCatchUpExcludedTeams = mutation({
  args: {
    orgId: v.string(),
    excludedTeamIds: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    const orgTeamIds = await getUserTeamIds(ctx, user._id, args.orgId)
    const prev = user.catchUpExcludedTeamIds ?? []
    const preserved = filter(prev, (id) => !includes(orgTeamIds, id))
    const merged = uniq([...preserved, ...args.excludedTeamIds])
    await ctx.db.patch(user._id, {
      catchUpExcludedTeamIds: merged,
    })
    await scheduleDomainEvent(ctx, {
      distinctId: String(user._id),
      event: 'catch_up_excluded_teams_updated',
      properties: {
        org_id: args.orgId,
        excluded_team_count: merged.length,
      },
    })
    return merged
  },
})
