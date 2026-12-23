import { REVIEW_COMPLETION_OUTCOME, REVIEW_KIND } from '@karine/types/catch-up'
import { v } from 'convex/values'

export const reviewKindValidator = v.union(
  v.literal(REVIEW_KIND.startTheDay),
  v.literal(REVIEW_KIND.closeOut),
  v.literal(REVIEW_KIND.weeklyReview),
)

export const reviewTimeValidator = v.object({ hour: v.number(), minute: v.number() })

/** `weekday` is ISO: 1 = Monday … 7 = Sunday. */
export const weeklyReviewTimeValidator = v.object({ weekday: v.number(), hour: v.number(), minute: v.number() })

/** Review times on the user; a missing kind reads as its default. */
export const savedReviewTimesValidator = v.object({
  startTheDay: v.optional(reviewTimeValidator),
  closeOut: v.optional(reviewTimeValidator),
  weeklyReview: v.optional(weeklyReviewTimeValidator),
})

export const reviewCompletionOutcomeValidator = v.union(
  v.literal(REVIEW_COMPLETION_OUTCOME.finished),
  v.literal(REVIEW_COMPLETION_OUTCOME.dismissed),
)
