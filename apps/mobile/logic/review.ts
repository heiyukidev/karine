import { find, flatMap, includes, map, partition, reject, reverse, size, trim } from 'lodash'
import {
  MISSED_HABIT_TARGET_DECISION,
  PAUSED_SERIES_DECISION,
  REVIEW_COMPLETION_OUTCOME,
  REVIEW_DECISION,
  REVIEW_KIND,
  STALE_LIST_DECISION,
  type ReviewCompletionOutcome,
  type ReviewDecision,
  type ReviewKind,
  type WeeklyReviewDecision,
  type WeeklyReviewSection,
} from '@karine/types/catch-up'
import {
  reviewCardDecisions,
  weeklyReviewCardDecisions,
  type ReviewCardFacts,
  type WeeklyReviewCardFacts,
} from '@karine/task-logic/review-card'

import { getReviewRoute } from '@/logic/routes'
import { shouldRecordLeaveDismissal, type ReviewSeasonInput } from '@karine/task-logic/review-season'

/** Picker order when nothing is in season: the day's order, then the week's. */
export const REVIEW_KINDS: readonly ReviewKind[] = [
  REVIEW_KIND.startTheDay,
  REVIEW_KIND.closeOut,
  REVIEW_KIND.weeklyReview,
]

export const REVIEW_KIND_LABELS: Record<ReviewKind, string> = {
  [REVIEW_KIND.startTheDay]: 'Start the day',
  [REVIEW_KIND.closeOut]: 'Close out',
  [REVIEW_KIND.weeklyReview]: 'Weekly review',
}

/** Kinds whose cards are Late and starting today. Weekly review reads its cards by section. */
export const REVIEW_DAY_KINDS = [REVIEW_KIND.startTheDay, REVIEW_KIND.closeOut] as const

export const parseReviewKindParam = (raw: unknown): ReviewKind | undefined => {
  const value = Array.isArray(raw) ? raw[0] : raw
  return find(REVIEW_KINDS, (kind) => kind === value)
}

export type ReviewPickerRow = {
  kind: ReviewKind
  label: string
  /** Card count; null while loading. */
  count: number | null
  inSeason: boolean
}

/**
 * The bell's picker rows. Every kind is listed. In-season kinds come first, the latest
 * ritual first (Weekly review, then Close out, then Start the day), so the first row is the badge kind.
 */
export const buildReviewPickerRows = (input: {
  counts: Partial<Record<ReviewKind, number | undefined>>
  inSeasonKinds: readonly ReviewKind[]
}): ReviewPickerRow[] => {
  const rows = map(REVIEW_KINDS, (kind): ReviewPickerRow => {
    const count = input.counts[kind]
    return {
      kind,
      label: REVIEW_KIND_LABELS[kind],
      count: typeof count === 'number' ? count : null,
      inSeason: includes(input.inSeasonKinds, kind),
    }
  })
  const [inSeason, rest] = partition(rows, 'inSeason')
  return [...reverse(inSeason), ...rest]
}

/** The bell badge: the in-season kind's card count, or 0 when nothing is in season. */
export const resolveReviewBellCount = (rows: readonly ReviewPickerRow[]): number => {
  const first = rows[0]
  return first?.inSeason ? (first.count ?? 0) : 0
}

export const REVIEW_BELL_BADGE_CAP = 99

export const formatReviewBellBadge = (total: number): string | null => {
  if (total <= 0) return null
  if (total > REVIEW_BELL_BADGE_CAP) return `${REVIEW_BELL_BADGE_CAP}+`
  return String(total)
}

export const reviewBellA11y = (badge: string | null) => ({
  accessibilityRole: 'button' as const,
  accessibilityLabel: badge ? `Review, ${badge} cards` : 'Review',
})

export const reviewPickerRowA11yLabel = (row: ReviewPickerRow): string => {
  const parts = [row.label]
  if (row.count !== null) parts.push(`${row.count} ${row.count === 1 ? 'card' : 'cards'}`)
  if (row.inSeason) parts.push('due now')
  return parts.join(', ')
}

export type ReviewRoute = ReturnType<typeof getReviewRoute>

/** Picking a row opens the Review on that kind. */
export const resolveReviewPickRoute = (orgId: string | undefined, row: ReviewPickerRow): ReviewRoute | null => {
  const resolvedOrgId = trim(orgId ?? '')
  if (resolvedOrgId === '') return null
  return getReviewRoute(resolvedOrgId, row.kind)
}

/** Review tabs: all three kinds in the day's order. */
export const reviewScreenTabs = (): ReviewKind[] => [...REVIEW_KINDS]

/**
 * A day Review tab's count: the cards the server still lists, less those decided here. The server
 * drops a decided card later, so subtracting decided ids from its count would take them off twice.
 */
export const reviewCardsLeft = (
  cards: { overdue: readonly { _id: unknown }[]; dueToday: readonly { _id: unknown }[] },
  decidedIds: readonly string[],
): number => size(reject([...cards.overdue, ...cards.dueToday], (card) => includes(decidedIds, String(card._id))))

/** What an empty tab says. */
export const reviewEmptyMessage = (kind: ReviewKind): string => {
  if (kind === REVIEW_KIND.weeklyReview) {
    return 'No Tasks without a date, stale Lists, missed Habit targets or Paused Series to review.'
  }
  return kind === REVIEW_KIND.closeOut ? 'Nothing left to close out.' : 'Nothing to start the day with.'
}

/** The tab a Review opens on: the picked kind, else Start the day. */
export const initialReviewTab = (picked: ReviewKind | undefined): ReviewKind => picked ?? REVIEW_KIND.startTheDay

export type ReviewCardActionDefinition<D extends WeeklyReviewDecision = ReviewDecision> = {
  decision: D
  label: string
}

const REVIEW_DECISION_LABELS: Record<WeeklyReviewDecision, string> = {
  [REVIEW_DECISION.today]: 'Today',
  [REVIEW_DECISION.tomorrow]: 'Tomorrow',
  [REVIEW_DECISION.pickDate]: 'Pick date',
  [REVIEW_DECISION.clearDate]: 'No date',
  [REVIEW_DECISION.keep]: 'Keep',
  [REVIEW_DECISION.delay]: 'Delay',
  [REVIEW_DECISION.done]: 'Done',
  [REVIEW_DECISION.archive]: 'Archive',
  [REVIEW_DECISION.skip]: 'Skip',
  [PAUSED_SERIES_DECISION.resume]: 'Resume',
  [STALE_LIST_DECISION.open]: 'Open',
  [STALE_LIST_DECISION.markCollection]: 'Mark as Collection',
  [MISSED_HABIT_TARGET_DECISION.lowerTarget]: 'Lower target',
  [MISSED_HABIT_TARGET_DECISION.end]: 'End',
}

/** A Weekly review card's actions, in its section's order, cut for the viewer by the shared rule. */
export const weeklyReviewCardActions = (
  section: WeeklyReviewSection,
  card: WeeklyReviewCardFacts,
  viewerUserId: string | undefined,
): ReviewCardActionDefinition<WeeklyReviewDecision>[] =>
  map(weeklyReviewCardDecisions(section, card, viewerUserId), (decision) => ({
    decision,
    label: REVIEW_DECISION_LABELS[decision],
  }))

/** The actions one Start the day or Close out card shows the viewer, in the kind's order. */
export const reviewCardActions = (
  kind: ReviewKind,
  card: ReviewCardFacts,
  viewerUserId: string | undefined,
): ReviewCardActionDefinition[] =>
  map(reviewCardDecisions(kind, card, viewerUserId), (decision) => ({
    decision,
    label: REVIEW_DECISION_LABELS[decision],
  }))

export type ReviewCompletionWrite = { kind: ReviewKind; outcome: ReviewCompletionOutcome }

/**
 * Leaving the Review records a Review completion for a kind the user opened when it is in
 * season, or when the user emptied its stack here: `finished` when its stack is empty, else
 * `dismissed`. A peek before a kind's time records nothing (ADR-0032).
 */
export const reviewCompletionsOnLeave = (input: {
  openedKinds: readonly ReviewKind[]
  remainingCounts: Partial<Record<ReviewKind, number | undefined>>
  /** Kinds where the user decided cards until a stack ran out in this Review. */
  emptiedKinds: readonly ReviewKind[]
  season: ReviewSeasonInput | undefined
}): ReviewCompletionWrite[] =>
  flatMap(REVIEW_KINDS, (kind) => {
    if (!includes(input.openedKinds, kind)) return []
    const empty = (input.remainingCounts[kind] ?? 0) === 0
    const finishedHere = empty && includes(input.emptiedKinds, kind)
    if (!finishedHere && !shouldRecordLeaveDismissal(kind, input.season)) return []
    return [{ kind, outcome: empty ? REVIEW_COMPLETION_OUTCOME.finished : REVIEW_COMPLETION_OUTCOME.dismissed }]
  })

/**
 * The one Alert a Review error raises: none when the inline text under the card already shows it,
 * so a refused write reads once.
 */
export const reviewErrorAlert = (error: {
  inlineError: string | null
  alert: { title: string; message: string } | null
}): { title: string; message: string } | null => (error.inlineError ? null : error.alert)
