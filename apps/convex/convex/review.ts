import {
  DEFAULT_REVIEW_TIMES,
  MISSED_HABIT_TARGET_DECISION,
  REVIEW_DECISION,
  REVIEW_KIND,
  STALE_LIST_DECISION,
} from '@karine/types/catch-up'
import { ConvexError, v } from 'convex/values'
import { internalMutation, internalQuery, mutation, query } from './_generated/server'
import { queryAsOfMs } from './lib/asOf'
import { resolveUser } from './lib/auth'
import { applyReviewDecisionForUser as applyReviewDecisionForUserInner, loadReviewCardsForUser } from './lib/catchUp'
import { loadReviewSeasonForUser, recordReviewCompletion } from './lib/reviewCompletion'
import {
  reviewCompletionOutcomeValidator,
  reviewKindValidator,
  reviewTimeValidator,
  weeklyReviewTimeValidator,
} from './lib/reviewValidators'
import { summarizeReviewCards, summarizeWeeklyReviewCards } from './lib/reviewCardSummary'
import { toolScopeValidator } from './lib/toolScope'
import { emptyWeeklyReviewCards, loadWeeklyReviewCardsForUser } from './lib/weeklyReview'
import { applyStaleListDecision } from './lib/staleListDecision'
import { applyMissedHabitTargetDecision } from './lib/missedHabitTargets'

/** Review kinds with a Late / starting-today card source. Weekly review reads its sections instead. */
const reviewCardKind = v.union(v.literal(REVIEW_KIND.startTheDay), v.literal(REVIEW_KIND.closeOut))

const reviewKind = reviewKindValidator

/** Review Decision vocabulary, plus Catch Up's `do` (read as `today`). */
const reviewDecision = v.union(
  v.literal(REVIEW_DECISION.today),
  v.literal('do'),
  v.literal(REVIEW_DECISION.tomorrow),
  v.literal(REVIEW_DECISION.pickDate),
  v.literal(REVIEW_DECISION.clearDate),
  v.literal(REVIEW_DECISION.keep),
  v.literal(REVIEW_DECISION.delay),
  v.literal(REVIEW_DECISION.done),
  v.literal(REVIEW_DECISION.archive),
  v.literal(REVIEW_DECISION.skip),
)

const reviewDecisionArgs = {
  orgId: v.string(),
  kind: reviewKind,
  decision: reviewDecision,
  taskId: v.string(),
  timezone: v.string(),
  /** Local day `YYYY-MM-DD`, required for `pickDate`. */
  date: v.optional(v.string()),
}

const emptyReviewCards = () => ({
  overdue: [],
  dueToday: [],
  overdueCount: 0,
  dueTodayCount: 0,
  excludedTeamIds: [],
})

/** One Review kind's Task cards: `overdue` holds Late cards, `dueToday` cards starting today. */
export const listReviewCardsForCurrentUser = query({
  args: { orgId: v.string(), timezone: v.string(), kind: reviewCardKind, asOfMs: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) {
      return emptyReviewCards()
    }

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) {
      return emptyReviewCards()
    }

    return loadReviewCardsForUser(ctx, {
      user,
      orgId: args.orgId,
      timezone: args.timezone,
      nowMs: queryAsOfMs(args.asOfMs),
      kind: args.kind,
    })
  },
})

/** MCP read of one Review kind: card summaries with the decisions each card allows. */
export const listReviewCardSummariesForUser = internalQuery({
  args: { userId: v.id('users'), orgId: v.string(), timezone: v.string(), kind: reviewCardKind },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    const list = await loadReviewCardsForUser(ctx, {
      user,
      orgId: args.orgId,
      timezone: args.timezone,
      nowMs: Date.now(),
      kind: args.kind,
    })
    return summarizeReviewCards(list, { kind: args.kind, viewerUserId: String(user._id), timezone: args.timezone })
  },
})

/**
 * The Weekly review's cards by section: No date (oldest 15), Stale Lists, Missed Habit targets and
 * Paused Series.
 */
export const listWeeklyReviewCardsForCurrentUser = query({
  args: { orgId: v.string(), asOfMs: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return emptyWeeklyReviewCards()
    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) return emptyWeeklyReviewCards()
    return loadWeeklyReviewCardsForUser(ctx, { user, orgId: args.orgId, nowMs: queryAsOfMs(args.asOfMs) })
  },
})

/** MCP read of the Weekly review: sections in order, each card with the decisions it allows. */
export const listWeeklyReviewCardSummariesForUser = internalQuery({
  args: { userId: v.id('users'), orgId: v.string() },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    const nowMs = Date.now()
    const cards = await loadWeeklyReviewCardsForUser(ctx, { user, orgId: args.orgId, nowMs })
    return summarizeWeeklyReviewCards(cards, { viewerUserId: String(user._id), nowMs })
  },
})

export const applyReviewDecisionForCurrentUser = mutation({
  args: reviewDecisionArgs,
  returns: v.object({ ok: v.literal(true) }),
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    const result = await applyReviewDecisionForUserInner(ctx, user, { ...args, nowMs: Date.now() })
    return { ok: result.ok }
  },
})

const reviewSeasonValidator = v.object({
  reviewTimes: v.object({
    startTheDay: reviewTimeValidator,
    closeOut: reviewTimeValidator,
    weeklyReview: weeklyReviewTimeValidator,
  }),
  completions: v.array(v.object({ kind: reviewKind, completedAt: v.number() })),
})

/** The user's Review times and Review completions, for the in-season rule in `@karine/task-logic/review-season`. */
export const getReviewSeasonForCurrentUser = query({
  args: {},
  returns: reviewSeasonValidator,
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return { reviewTimes: DEFAULT_REVIEW_TIMES, completions: [] }
    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) return { reviewTimes: DEFAULT_REVIEW_TIMES, completions: [] }
    return loadReviewSeasonForUser(ctx, user)
  },
})

/** Records the kind's Review completion when the user finishes or dismisses that Review. */
export const completeReviewForCurrentUser = mutation({
  args: { kind: reviewKind, outcome: reviewCompletionOutcomeValidator },
  returns: v.id('reviewCompletions'),
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return recordReviewCompletion(ctx, user, { ...args, nowMs: Date.now() })
  },
})

export const applyReviewDecisionForUser = internalMutation({
  args: { userId: v.id('users'), ...reviewDecisionArgs, scope: v.optional(toolScopeValidator) },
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
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    const { userId: _userId, ...decisionArgs } = args
    return applyReviewDecisionForUserInner(ctx, user, { ...decisionArgs, nowMs: Date.now() })
  },
})

const staleListDecision = v.union(
  v.literal(STALE_LIST_DECISION.open),
  v.literal(STALE_LIST_DECISION.archive),
  v.literal(STALE_LIST_DECISION.markCollection),
  v.literal(STALE_LIST_DECISION.keep),
)

/** MCP write of a Stale List card's decision; archive and mark as Collection are owner only. */
export const applyStaleListDecisionForUser = internalMutation({
  args: { userId: v.id('users'), orgId: v.string(), listId: v.string(), decision: staleListDecision },
  returns: v.object({ ok: v.literal(true), decision: staleListDecision, listId: v.string() }),
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return applyStaleListDecision(ctx, user, { orgId: args.orgId, listId: args.listId, decision: args.decision })
  },
})

/**
 * MCP write of a Missed Habit targets card: keep writes nothing, lower target is
 * the Habit edit, end is the Habit Pause. Web and mobile call those Habit writes directly.
 */
export const applyMissedHabitTargetDecisionForUser = internalMutation({
  args: {
    userId: v.id('users'),
    orgId: v.string(),
    habitId: v.id('habits'),
    decision: v.union(
      v.literal(MISSED_HABIT_TARGET_DECISION.keep),
      v.literal(MISSED_HABIT_TARGET_DECISION.lowerTarget),
      v.literal(MISSED_HABIT_TARGET_DECISION.end),
    ),
    target: v.optional(v.number()),
  },
  returns: v.object({
    ok: v.literal(true),
    habitId: v.id('habits'),
    decision: v.union(
      v.literal(MISSED_HABIT_TARGET_DECISION.keep),
      v.literal(MISSED_HABIT_TARGET_DECISION.lowerTarget),
      v.literal(MISSED_HABIT_TARGET_DECISION.end),
    ),
    target: v.optional(v.number()),
  }),
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    const { userId: _userId, ...decisionArgs } = args
    return applyMissedHabitTargetDecision(ctx, user, decisionArgs)
  },
})
