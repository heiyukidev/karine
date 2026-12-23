import { includes } from 'lodash'
import { REVIEW_DECISION, reviewDecisionsForCard, type ReviewDecision, type ReviewKind } from '@karine/types/catch-up'
import { reviewCardFlags, type ReviewCardFacts } from '@karine/task-logic/review-card'

/** Same limits the Review write enforces, said as a sentence a tool caller can read back; undefined when allowed. */
export const reviewCardRefusal = (
  kind: ReviewKind,
  decision: ReviewDecision,
  card: ReviewCardFacts,
  viewerUserId: string,
): string | undefined => {
  const flags = reviewCardFlags(card, viewerUserId)
  const allowed = reviewDecisionsForCard(kind, flags)
  if (includes(allowed, decision)) return undefined
  if (!flags.isOwner) {
    return `This Task belongs to a teammate: only its Owner can take ${decision}. You can take ${allowed.join(', ')}.`
  }
  if (flags.isSeries) {
    return `A Series card takes ${allowed.join(', ')}, not ${decision}.`
  }
  if (decision === REVIEW_DECISION.clearDate) return `This Task has no start to clear. It takes ${allowed.join(', ')}.`
  return `${decision} needs a Series current open slot. This card takes ${allowed.join(', ')}.`
}
