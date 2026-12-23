import { get, includes, map } from 'lodash'
import {
  WEEKLY_REVIEW_SECTION,
  missedHabitTargetCardDecisions,
  noDateCardDecisions,
  pausedSeriesCardDecisions,
  reviewDecisionsForCard,
  staleListCardDecisions,
  staleListQuietLabel,
  type MissedHabitTargetDecision,
  type PausedSeriesDecision,
  type ReviewDecision,
  type ReviewKind,
  type StaleListDecision,
  type WeeklyReviewSection,
} from '@karine/types/catch-up'
import { occurrenceWriteArgs } from '@karine/types/series'

/** The raw facts of a Review card every surface already holds: the Task row or its Series slot. */
export type ReviewCardFacts = {
  /** A Task id, or a Series current open slot id (`<seriesId>::<slotMs>`). */
  _id: string
  ownerId?: string | null
  /** The stored recurrence, as loaded; only its `rrule` decides Series. */
  recurrence?: unknown
  /** The Task start (`dueTime`); none on a No date card. */
  dueTime?: number | null
}

/** The flags the per-card rule reads, derived the same way on every surface. */
export type ReviewCardFlags = {
  isOwner: boolean
  isSeries: boolean
  isSeriesSlot: boolean
  hasStart: boolean
}

/** An empty or missing viewer id owns nothing, so a signed-out read never offers Owner decisions. */
const isViewer = (userId: string | null | undefined, viewerUserId: string | null | undefined): boolean =>
  !!viewerUserId && userId === viewerUserId

/**
 * A card's flags: Owner when the viewer owns the Task, Series when it is a Series slot or its
 * recurrence carries an `rrule`. The server's `normalizeRecurrence` never changes `rrule`, so
 * reading it raw is the same reading.
 */
export function reviewCardFlags(card: ReviewCardFacts, viewerUserId: string | null | undefined): ReviewCardFlags {
  const isSeriesSlot = occurrenceWriteArgs(String(card._id)).slot !== undefined
  const rrule = get(card.recurrence, 'rrule')
  return {
    isOwner: isViewer(card.ownerId, viewerUserId),
    isSeries: isSeriesSlot || (typeof rrule === 'string' && rrule !== ''),
    isSeriesSlot,
    hasStart: typeof card.dueTime === 'number',
  }
}

/**
 * The Review Decisions a Start the day or Close out card offers the viewer, in button order. The
 * Review stacks, the MCP card list and its refusal all read this, so they never disagree.
 */
export function reviewCardDecisions(
  kind: ReviewKind,
  card: ReviewCardFacts,
  viewerUserId: string | null | undefined,
): ReviewDecision[] {
  return reviewDecisionsForCard(kind, reviewCardFlags(card, viewerUserId))
}

/** A Weekly review card: a Task (No date, Paused Series), a Stale List with its owners, or a Habit with its target. */
export type WeeklyReviewCardFacts = ReviewCardFacts & {
  ownerIds?: readonly string[]
  target?: number
}

/** The decision type each Weekly review section's cards take. */
export type WeeklyReviewSectionDecision<S extends WeeklyReviewSection> = {
  noDate: ReviewDecision
  staleLists: StaleListDecision
  missedHabitTargets: MissedHabitTargetDecision
  pausedSeries: PausedSeriesDecision
}[S]

/**
 * A Weekly review card's decisions for the viewer: No date cut for the Owner and a missing start,
 * Stale Lists cut for a List owner, Missed Habit targets without Lower target at a target of 1,
 * Paused Series as is.
 */
export function weeklyReviewCardDecisions<S extends WeeklyReviewSection>(
  section: S,
  card: WeeklyReviewCardFacts,
  viewerUserId: string | null | undefined,
): WeeklyReviewSectionDecision<S>[] {
  return weeklyDecisions(section, card, viewerUserId) as WeeklyReviewSectionDecision<S>[]
}

const weeklyDecisions = (
  section: WeeklyReviewSection,
  card: WeeklyReviewCardFacts,
  viewerUserId: string | null | undefined,
) => {
  if (section === WEEKLY_REVIEW_SECTION.pausedSeries) return pausedSeriesCardDecisions()
  if (section === WEEKLY_REVIEW_SECTION.staleLists) {
    return staleListCardDecisions({ isOwner: includes(map(card.ownerIds, String), viewerUserId || undefined) })
  }
  if (section === WEEKLY_REVIEW_SECTION.missedHabitTargets) {
    return missedHabitTargetCardDecisions({ target: card.target ?? 1 })
  }
  const { isOwner, hasStart } = reviewCardFlags(card, viewerUserId)
  return noDateCardDecisions({ isOwner, hasStart })
}

/**
 * What a Weekly review card shows: a Task's title and List, a Stale List's name and how long it
 * went quiet, or a Habit's title (its "n of target" line is the stack's own).
 */
export function weeklyReviewCardHeading(
  section: WeeklyReviewSection,
  card: { title?: string | null; teamName?: string | null; name?: string; lastActivityAt?: number },
  nowMs: number,
): { title: string; detail?: string } {
  if (section === WEEKLY_REVIEW_SECTION.staleLists) {
    return {
      title: card.name || 'Untitled List',
      ...(card.lastActivityAt !== undefined ? { detail: staleListQuietLabel(card.lastActivityAt, nowMs) } : {}),
    }
  }
  if (section === WEEKLY_REVIEW_SECTION.missedHabitTargets) return { title: card.title || 'Untitled Habit' }
  return { title: card.title || 'Untitled task', ...(card.teamName ? { detail: card.teamName } : {}) }
}
