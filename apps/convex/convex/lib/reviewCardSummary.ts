import {
  REVIEW_KIND,
  WEEKLY_REVIEW_SECTION,
  WEEKLY_REVIEW_SECTIONS,
  reviewDecisionsForCard,
  staleListDaysSinceActivity,
  type StaleListDecision,
  type ReviewDecision,
  type MissedHabitTargetDecision,
  type ReviewKind,
  type WeeklyReviewDecision,
  type WeeklyReviewSection,
} from '@karine/types/catch-up'
import { reviewCardFlags, weeklyReviewCardDecisions } from '@karine/task-logic/review-card'
import type { StaleListCard, WeeklyReviewCards } from './weeklyReview'
import type { MissedHabitTargetCard } from './missedHabitTargets'
import { countBy, filter, includes, map } from 'lodash'
import { DateTime } from 'luxon'
import type { CatchUpBacklogCard, CatchUpBacklogList } from './catchUp'

export type ReviewCardBucket = 'late' | 'startingToday'

/** One Review card as MCP sees it: enough to propose and apply a Review Decision. */
export type ReviewCardSummary = {
  /** Pass back as `taskId` to `apply_review_decision`; a Series current open slot carries its slot. */
  taskId: string
  title: string
  listName: string
  bucket: ReviewCardBucket
  /** Local start: `YYYY-MM-DD` for a day-level start, `YYYY-MM-DD HH:mm` for a time-specific one. */
  start?: string
  isOwner: boolean
  isSeries: boolean
  decisions: ReviewDecision[]
}

export type ReviewCardSummaryList = {
  kind: ReviewKind
  lateCount: number
  startingTodayCount: number
  cards: ReviewCardSummary[]
}

const formatLocalStart = (startMs: number | undefined, timezone: string): string | undefined => {
  if (typeof startMs !== 'number') return undefined
  const local = DateTime.fromMillis(startMs, { zone: timezone })
  const isDayLevel = local.hour === 0 && local.minute === 0
  return local.toFormat(isDayLevel ? 'yyyy-LL-dd' : 'yyyy-LL-dd HH:mm')
}

const summarizeCard = (
  card: CatchUpBacklogCard,
  bucket: ReviewCardBucket,
  params: { kind: ReviewKind; viewerUserId: string; timezone: string },
): ReviewCardSummary => {
  const flags = reviewCardFlags(card, params.viewerUserId)
  return {
    taskId: String(card._id),
    title: card.title ?? '',
    listName: card.teamName,
    bucket,
    start: formatLocalStart(card.dueTime, params.timezone),
    isOwner: flags.isOwner,
    isSeries: flags.isSeries,
    decisions: reviewDecisionsForCard(params.kind, flags),
  }
}

/** Late cards first, then cards starting today, each with the decisions that card allows the viewer. */
export const summarizeReviewCards = (
  list: Pick<CatchUpBacklogList, 'overdue' | 'dueToday'>,
  params: { kind: ReviewKind; viewerUserId: string; timezone: string },
): ReviewCardSummaryList => ({
  kind: params.kind,
  lateCount: list.overdue.length,
  startingTodayCount: list.dueToday.length,
  cards: [
    ...map(list.overdue, (card) => summarizeCard(card, 'late', params)),
    ...map(list.dueToday, (card) => summarizeCard(card, 'startingToday', params)),
  ],
})

/** One Weekly review card as MCP sees it. */
export type WeeklyReviewCardSummary = {
  /** Pass back as `taskId`: to `apply_review_decision` on a No date card, to the Series writes on a Paused Series. */
  taskId: string
  title: string
  listName: string
  section: WeeklyReviewSection
  isOwner: boolean
  decisions: WeeklyReviewDecision[]
}

/** One Stale List card as MCP sees it: a List, not a Task. */
export type StaleListCardSummary = {
  /** Pass back as `listId` to `apply_review_decision` with kind weeklyReview. */
  listId: string
  title: string
  section: typeof WEEKLY_REVIEW_SECTION.staleLists
  isOwner: boolean
  /** List last activity, ISO 8601. */
  lastActivityAt: string
  daysSinceActivity: number
  decisions: StaleListDecision[]
}

/** One Missed Habit targets card as MCP sees it. */
export type MissedHabitTargetCardSummary = {
  /** Pass back as `habitId` to `apply_review_decision` with kind weeklyReview. */
  habitId: string
  title: string
  section: typeof WEEKLY_REVIEW_SECTION.missedHabitTargets
  /** Habit checks in the last finished calendar period. */
  count: number
  target: number
  /** That period's first and last local day, `YYYY-MM-DD`, in the Habit's timezone. */
  periodStart: string
  periodEnd: string
  decisions: MissedHabitTargetDecision[]
}

export type WeeklyReviewSectionSummary = {
  section: WeeklyReviewSection
  label: string
  /** Cards the section holds; `cards` may be fewer (No date is capped per session). */
  total: number
  cards: Array<WeeklyReviewCardSummary | StaleListCardSummary | MissedHabitTargetCardSummary>
}

export type WeeklyReviewSummaryList = {
  kind: typeof REVIEW_KIND.weeklyReview
  sections: WeeklyReviewSectionSummary[]
}

const summarizeWeeklyCard = (
  card: CatchUpBacklogCard,
  section: WeeklyReviewSection,
  viewerUserId: string,
): WeeklyReviewCardSummary => {
  return {
    taskId: String(card._id),
    title: card.title ?? '',
    listName: card.teamName,
    section,
    isOwner: reviewCardFlags(card, viewerUserId).isOwner,
    decisions: weeklyReviewCardDecisions(section, card, viewerUserId),
  }
}

const summarizeStaleListCard = (
  card: StaleListCard,
  params: { viewerUserId: string; nowMs: number },
): StaleListCardSummary => {
  const isOwner = card.ownerIds.includes(params.viewerUserId)
  return {
    listId: String(card._id),
    title: card.name,
    section: WEEKLY_REVIEW_SECTION.staleLists,
    isOwner,
    lastActivityAt: new Date(card.lastActivityAt).toISOString(),
    daysSinceActivity: staleListDaysSinceActivity(card.lastActivityAt, params.nowMs),
    decisions: weeklyReviewCardDecisions(WEEKLY_REVIEW_SECTION.staleLists, card, params.viewerUserId),
  }
}

const localDay = (ms: number, timezone: string): string =>
  DateTime.fromMillis(ms, { zone: timezone }).toFormat('yyyy-LL-dd')

const summarizeMissedHabitTargetCard = (card: MissedHabitTargetCard): MissedHabitTargetCardSummary => ({
  habitId: String(card._id),
  title: card.title,
  section: WEEKLY_REVIEW_SECTION.missedHabitTargets,
  count: card.count,
  target: card.target,
  periodStart: localDay(card.periodStartMs, card.timezone),
  periodEnd: localDay(card.periodEndMs, card.timezone),
  decisions: weeklyReviewCardDecisions(WEEKLY_REVIEW_SECTION.missedHabitTargets, card, undefined),
})

/** Weekly review sections in order, each card with the decisions it allows the viewer. */
export const summarizeWeeklyReviewCards = (
  cards: Pick<WeeklyReviewCards, 'sections'>,
  params: { viewerUserId: string; nowMs?: number },
): WeeklyReviewSummaryList => ({
  kind: REVIEW_KIND.weeklyReview,
  sections: map(WEEKLY_REVIEW_SECTIONS, ({ section, label }): WeeklyReviewSectionSummary => {
    if (section === WEEKLY_REVIEW_SECTION.staleLists) {
      const source = cards.sections[section]
      const nowMs = params.nowMs ?? Date.now()
      return {
        section,
        label,
        total: source.total,
        cards: map(source.cards, (card) => summarizeStaleListCard(card, { viewerUserId: params.viewerUserId, nowMs })),
      }
    }
    if (section === WEEKLY_REVIEW_SECTION.missedHabitTargets) {
      const habits = cards.sections[section]
      return { section, label, total: habits.total, cards: map(habits.cards, summarizeMissedHabitTargetCard) }
    }
    const source = cards.sections[section]
    return {
      section,
      label,
      total: source.total,
      cards: map(source.cards, (card) => summarizeWeeklyCard(card, section, params.viewerUserId)),
    }
  }),
})

/**
 * Only the cards a "Let Karine finish" hand-off named, in list order. An id that is no longer
 * a card (decided elsewhere since) is left out; counts follow the scoped cards.
 */
export const scopeReviewCardSummaries = (
  list: ReviewCardSummaryList,
  taskIds: readonly string[],
): ReviewCardSummaryList => {
  const cards = filter(list.cards, (card) => includes(taskIds, card.taskId))
  const buckets = countBy(cards, 'bucket')
  return {
    ...list,
    lateCount: buckets.late ?? 0,
    startingTodayCount: buckets.startingToday ?? 0,
    cards,
  }
}

/** The id a Weekly review card is addressed by: its List, its Habit, or its Task. */
const weeklyReviewCardId = (card: WeeklyReviewSectionSummary['cards'][number]): string => {
  if ('listId' in card) return card.listId
  if ('habitId' in card) return card.habitId
  return card.taskId
}

/**
 * The Weekly review sections, keeping only the cards a "Let Karine finish" hand-off named.
 * A Paused Series card is keyed by its Series Task id, a Stale List card by its List id and a
 * Missed Habit targets card by its Habit id, so one id list covers every section. `total`
 * follows the scoped cards.
 */
export const scopeWeeklyReviewSummaries = (
  list: WeeklyReviewSummaryList,
  taskIds: readonly string[],
): WeeklyReviewSummaryList => ({
  ...list,
  sections: map(list.sections, (section) => {
    const cards = filter(section.cards, (card) => includes(taskIds, weeklyReviewCardId(card)))
    return { ...section, total: cards.length, cards }
  }),
})
