import {
  isValidReviewTime,
  isValidWeeklyReviewTime,
  resolveReviewTimes,
  type ReviewCompletion,
  type ReviewCompletionOutcome,
  type ReviewKind,
  type ReviewTimes,
} from '@karine/types/catch-up'
import { ConvexError } from 'convex/values'
import { isEmpty, isUndefined, keys, map, omitBy } from 'lodash'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { scheduleDomainEvent } from './productAnalytics'

export type ReviewSeason = {
  reviewTimes: ReviewTimes
  completions: ReviewCompletion[]
}

/** What a client needs for the in-season rule: the user's Review times and every Review completion. */
export const loadReviewSeasonForUser = async (ctx: QueryCtx, user: Doc<'users'>): Promise<ReviewSeason> => {
  const rows = await ctx.db
    .query('reviewCompletions')
    .withIndex('by_userId_and_kind', (q) => q.eq('userId', user._id))
    .collect()
  return {
    reviewTimes: resolveReviewTimes(user.reviewTimes),
    completions: map(rows, (row) => ({ kind: row.kind, completedAt: row.completedAt })),
  }
}

/** Finish and dismiss both record the kind's Review completion; the latest wins. */
export const recordReviewCompletion = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: { kind: ReviewKind; outcome: ReviewCompletionOutcome; nowMs: number },
) => {
  const existing = await ctx.db
    .query('reviewCompletions')
    .withIndex('by_userId_and_kind', (q) => q.eq('userId', user._id).eq('kind', args.kind))
    .unique()
  const row = { outcome: args.outcome, completedAt: args.nowMs }
  let completionId = existing?._id
  if (completionId) {
    await ctx.db.patch(completionId, row)
  } else {
    completionId = await ctx.db.insert('reviewCompletions', { userId: user._id, kind: args.kind, ...row })
  }
  await scheduleDomainEvent(ctx, {
    distinctId: String(user._id),
    event: 'review_completed',
    properties: { review_kind: args.kind, outcome: args.outcome },
  })
  return completionId
}

/** Patches only the kinds given; the rest keep their saved value or default. */
export const updateReviewTimesForUser = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: Partial<ReviewTimes>,
): Promise<ReviewTimes> => {
  if (args.startTheDay && !isValidReviewTime(args.startTheDay)) throw new ConvexError('Invalid Start the day time')
  if (args.closeOut && !isValidReviewTime(args.closeOut)) throw new ConvexError('Invalid Close out time')
  if (args.weeklyReview && !isValidWeeklyReviewTime(args.weeklyReview)) {
    throw new ConvexError('Invalid Weekly review time')
  }
  const patch = omitBy(
    { startTheDay: args.startTheDay, closeOut: args.closeOut, weeklyReview: args.weeklyReview },
    isUndefined,
  )
  if (isEmpty(patch)) return resolveReviewTimes(user.reviewTimes)
  const reviewTimes = { ...user.reviewTimes, ...patch }
  await ctx.db.patch(user._id, { reviewTimes })
  await scheduleDomainEvent(ctx, {
    distinctId: String(user._id),
    event: 'review_times_updated',
    properties: { review_kinds: keys(patch).join(',') },
  })
  return resolveReviewTimes(reviewTimes)
}
