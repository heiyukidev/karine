import { find, get, includes, map, sortBy, sumBy, values } from 'lodash'
import { DateTime } from 'luxon'
import {
  MISSED_HABIT_TARGET_DECISION,
  PAUSED_SERIES_DECISION,
  REVIEW_DECISION,
  STALE_LIST_DECISION,
  REVIEW_KIND,
  type ReviewDecision,
  type ReviewKind,
  type WeeklyReviewDecision,
  type ReviewTimes,
  type WeeklyReviewSection,
} from '@karine/types/catch-up'
import {
  reviewCardDecisions,
  weeklyReviewCardDecisions,
  type ReviewCardFacts,
  type WeeklyReviewCardFacts,
} from '@karine/task-logic/review-card'
import { parseReviewTimeValue } from '@karine/task-logic/review-season'

/** Review kinds in their canonical order: Start the day, Close out, Weekly review. */
export const REVIEW_KINDS: readonly ReviewKind[] = [
  REVIEW_KIND.startTheDay,
  REVIEW_KIND.closeOut,
  REVIEW_KIND.weeklyReview,
]

export const REVIEW_KIND_LABEL: Record<ReviewKind, string> = {
  [REVIEW_KIND.startTheDay]: 'Start the day',
  [REVIEW_KIND.closeOut]: 'Close out',
  [REVIEW_KIND.weeklyReview]: 'Weekly review',
}

/** Review kinds whose cards are Late and starting today. Weekly review reads its cards by section. */
export const REVIEW_KINDS_WITH_CARDS: readonly ReviewKind[] = [REVIEW_KIND.startTheDay, REVIEW_KIND.closeOut]

export type ReviewCardKind = typeof REVIEW_KIND.startTheDay | typeof REVIEW_KIND.closeOut

export const isReviewCardKind = (kind: ReviewKind): kind is ReviewCardKind => includes(REVIEW_KINDS_WITH_CARDS, kind)

export const REVIEW_ROUTE = 'org-review'

const REVIEW_KIND_SLUG: Record<ReviewKind, string> = {
  [REVIEW_KIND.startTheDay]: 'start-the-day',
  [REVIEW_KIND.closeOut]: 'close-out',
  [REVIEW_KIND.weeklyReview]: 'weekly-review',
}

export const reviewKindSlug = (kind: ReviewKind): string => REVIEW_KIND_SLUG[kind]

export const reviewKindFromSlug = (slug: unknown): ReviewKind | undefined =>
  find(REVIEW_KINDS, (kind) => REVIEW_KIND_SLUG[kind] === slug)

export const reviewLocation = (orgId: string, kind: ReviewKind) => ({
  name: REVIEW_ROUTE,
  params: { orgId, kind: reviewKindSlug(kind) },
})

export type ReviewSectionRow = {
  kind: ReviewKind
  label: string
  /** Cards waiting. */
  count: number
  inSeason: boolean
  selected: boolean
}

/** The Tasks-sidebar Review section: every kind, always; in-season kinds first, then canonical order. */
export function buildReviewSectionRows(input: {
  counts: Partial<Record<ReviewKind, number>>
  inSeason: readonly ReviewKind[]
  selectedKind: ReviewKind | undefined
}): ReviewSectionRow[] {
  const rows = map(REVIEW_KINDS, (kind, order) => ({
    order,
    row: {
      kind,
      label: REVIEW_KIND_LABEL[kind],
      count: get(input.counts, kind) ?? 0,
      inSeason: includes(input.inSeason, kind),
      selected: input.selectedKind === kind,
    },
  }))
  return map(
    sortBy(rows, ({ row, order }) => [row.inSeason ? 0 : 1, order]),
    'row',
  )
}

export type ReviewDecisionControl<D extends WeeklyReviewDecision = ReviewDecision> = {
  decision: D
  label: string
  /** The single lowercase key that takes this decision in the card stack. */
  key: string
}

const D = REVIEW_DECISION

const REVIEW_DECISION_CONTROLS: Record<WeeklyReviewDecision, Omit<ReviewDecisionControl, 'decision'>> = {
  [D.today]: { label: 'Today', key: 't' },
  [D.tomorrow]: { label: 'Tomorrow', key: 'm' },
  [D.pickDate]: { label: 'Pick date', key: 'p' },
  [D.clearDate]: { label: 'Clear date', key: 'c' },
  [D.keep]: { label: 'Keep', key: 'k' },
  [D.delay]: { label: 'Delay', key: 'l' },
  [D.done]: { label: 'Done', key: 'd' },
  [D.archive]: { label: 'Archive', key: 'a' },
  [D.skip]: { label: 'Skip', key: 's' },
  [PAUSED_SERIES_DECISION.resume]: { label: 'Resume', key: 'r' },
  [STALE_LIST_DECISION.open]: { label: 'Open', key: 'o' },
  [STALE_LIST_DECISION.markCollection]: { label: 'Mark as Collection', key: 'c' },
  [MISSED_HABIT_TARGET_DECISION.lowerTarget]: { label: 'Lower target', key: 'o' },
  [MISSED_HABIT_TARGET_DECISION.end]: { label: 'End', key: 'e' },
}

export const reviewDecisionControl = <D extends WeeklyReviewDecision>(decision: D): ReviewDecisionControl<D> => ({
  decision,
  ...REVIEW_DECISION_CONTROLS[decision],
})

/** The decision buttons one card offers the viewer, in the kind's order. */
export const reviewCardDecisionControls = (
  kind: ReviewKind,
  card: ReviewCardFacts,
  viewerUserId: string | undefined,
): ReviewDecisionControl[] => map(reviewCardDecisions(kind, card, viewerUserId), reviewDecisionControl)

/** The decision a key press takes, or undefined when the key is not one of the offered shortcuts. */
export function reviewDecisionForKey<D extends WeeklyReviewDecision>(
  event: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean },
  controls: readonly ReviewDecisionControl<D>[],
): D | undefined {
  if (event.metaKey || event.ctrlKey || event.altKey) return undefined
  const key = event.key.toLowerCase()
  return find(controls, (control) => control.key === key)?.decision
}

export type ReviewCardBucket = 'late' | 'startingToday'

/** Late cards first, then cards starting today, each tagged with its bucket. */
export function orderReviewCards<T>(
  list: { overdue: T[]; dueToday: T[] } | undefined,
): Array<T & { bucket: ReviewCardBucket }> {
  if (!list) return []
  return [
    ...map(list.overdue, (card) => ({ ...card, bucket: 'late' as const })),
    ...map(list.dueToday, (card) => ({ ...card, bucket: 'startingToday' as const })),
  ]
}

/**
 * Finishing a stack: the user decided at least one card, every card is gone, and no write
 * is in flight. Opening an empty stack is not a finish; the user ends it explicitly.
 */
export const reviewStackShouldFinish = (input: {
  visibleCount: number
  inFlight: boolean
  decidedCount: number
  completed: boolean
}): boolean => !input.completed && !input.inFlight && input.decidedCount > 0 && input.visibleCount === 0

/** The Review times write for a typed `HH:mm`, or null when it is incomplete or already saved. */
export const reviewTimePatch = (
  current: ReviewTimes,
  kind: keyof ReviewTimes,
  value: string,
): Partial<ReviewTimes> | null => {
  const time = parseReviewTimeValue(value)
  if (!time || (time.hour === current[kind].hour && time.minute === current[kind].minute)) return null
  return kind === 'weeklyReview' ? { weeklyReview: { ...current.weeklyReview, ...time } } : { [kind]: time }
}

export const reviewProgressLabel = (index: number, total: number): string => (total > 0 ? `${index} of ${total}` : '')

/** Pick date never goes earlier than tomorrow in the user's timezone, as an `<input type="date">` value. */
export const reviewEarliestPickDate = (nowMs: number, timezone: string): string =>
  DateTime.fromMillis(nowMs, { zone: timezone }).plus({ days: 1 }).toISODate() ?? ''

/** The decision buttons a Weekly review card offers the viewer, in its section's order. */
export const weeklyReviewCardDecisionControls = (
  section: WeeklyReviewSection,
  card: WeeklyReviewCardFacts,
  viewerUserId: string | undefined,
): ReviewDecisionControl<WeeklyReviewDecision>[] =>
  map(weeklyReviewCardDecisions(section, card, viewerUserId), reviewDecisionControl)

/** Cards the Weekly review holds now, every section summed. */
export const weeklyReviewCardCount = (
  sections: Partial<Record<WeeklyReviewSection, { cards: unknown[] }>> | undefined,
): number => sumBy(values(sections ?? {}), (entry) => entry?.cards.length ?? 0)
