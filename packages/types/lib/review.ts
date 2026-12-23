import { filter, find, includes, values } from 'lodash'
import {
  CATCH_UP_ATTENTION_REASON,
  CATCH_UP_DECISION,
  type CatchUpAttentionReason,
  type CatchUpDecision,
} from './catchUp'
import { parseClosed } from './closedVocabulary'

/** Review kinds (ADR-0032). Catch Up is the code alias of Start the day. */
export const REVIEW_KIND = {
  startTheDay: 'startTheDay',
  closeOut: 'closeOut',
  weeklyReview: 'weeklyReview',
} as const

export type ReviewKind = (typeof REVIEW_KIND)[keyof typeof REVIEW_KIND]

export function parseReviewKind(raw: unknown): ReviewKind | undefined {
  return parseClosed(REVIEW_KIND, raw)
}

/** The shared Review Decision vocabulary on a Task card. `skip` is the Series current open slot skip. */
export const REVIEW_DECISION = {
  today: 'today',
  tomorrow: 'tomorrow',
  pickDate: 'pickDate',
  clearDate: 'clearDate',
  keep: 'keep',
  delay: 'delay',
  done: 'done',
  archive: 'archive',
  skip: 'skip',
} as const

export type ReviewDecision = (typeof REVIEW_DECISION)[keyof typeof REVIEW_DECISION]

/** Accepts the Review vocabulary plus Catch Up's `do`, which is `today`. */
export function parseReviewDecision(raw: unknown): ReviewDecision | undefined {
  if (raw === CATCH_UP_DECISION.do) return REVIEW_DECISION.today
  return parseClosed(REVIEW_DECISION, raw)
}

export function reviewDecisionFromCatchUpDecision(decision: CatchUpDecision): ReviewDecision {
  return decision === CATCH_UP_DECISION.do ? REVIEW_DECISION.today : decision
}

const D = REVIEW_DECISION

/**
 * What each kind offers, in button order (ADR-0032). Start the day keeps Catch Up's four;
 * Close out moves, keeps or settles the day's leftovers.
 */
export const REVIEW_DECISIONS_BY_KIND: Record<ReviewKind, readonly ReviewDecision[]> = {
  [REVIEW_KIND.startTheDay]: [D.today, D.delay, D.done, D.archive],
  [REVIEW_KIND.closeOut]: [D.tomorrow, D.pickDate, D.keep, D.done, D.archive, D.skip],
  [REVIEW_KIND.weeklyReview]: [D.tomorrow, D.pickDate, D.clearDate, D.keep, D.done, D.archive, D.skip],
}

/** A kind whose Series card offers a narrower set than the kind: Close out takes only done or skip. */
const REVIEW_SERIES_DECISIONS_BY_KIND: Partial<Record<ReviewKind, readonly ReviewDecision[]>> = {
  [REVIEW_KIND.closeOut]: [D.done, D.skip],
}

/** What a Series card of this kind may take before the Owner and slot cuts. */
const seriesCardDecisions = (kind: ReviewKind): readonly ReviewDecision[] =>
  REVIEW_SERIES_DECISIONS_BY_KIND[kind] ?? REVIEW_DECISIONS_BY_KIND[kind]

/** Whether a Series card of this kind may take the decision at all (no date move, Close out only done or skip). */
export function reviewSeriesCardOffersDecision(kind: ReviewKind, decision: ReviewDecision): boolean {
  return includes(seriesCardDecisions(kind), decision) && !includes(REVIEW_DATE_MOVE_DECISIONS, decision)
}

export function reviewKindOffersDecision(kind: ReviewKind, decision: ReviewDecision): boolean {
  return includes(REVIEW_DECISIONS_BY_KIND[kind], decision)
}

/**
 * Decisions that move or clear the Task start: Owner only, and refused on a Series card,
 * which takes `skip` of its current open slot instead.
 */
export const REVIEW_DATE_MOVE_DECISIONS: readonly ReviewDecision[] = [D.tomorrow, D.pickDate, D.clearDate]

/**
 * What a non-Owner may take. `today` stays because Start the day's Catch Up Do
 * already lets a Delegate start a shared Task today.
 */
export const REVIEW_NON_OWNER_DECISIONS: readonly ReviewDecision[] = [D.keep, D.done, D.delay, D.today]

/**
 * The Review Decisions one card allows from already derived flags: the kind's set (a Series
 * card's narrower set in Close out), cut to the non-Owner set for a teammate's Task, without
 * date moves on a Series card, without `clearDate` on a card with no start (`hasStart: false`),
 * and with `skip` only on a Series current open slot. Callers holding a card read
 * `reviewCardDecisions` in `@karine/task-logic/review-card`, which derives the flags.
 */
export function reviewDecisionsForCard(
  kind: ReviewKind,
  card: { isOwner: boolean; isSeries: boolean; isSeriesSlot: boolean; hasStart?: boolean },
): ReviewDecision[] {
  return filter(REVIEW_DECISIONS_BY_KIND[kind], (decision) => {
    if (!card.isOwner && !includes(REVIEW_NON_OWNER_DECISIONS, decision)) return false
    if (card.isSeries && !reviewSeriesCardOffersDecision(kind, decision)) return false
    if (decision === D.clearDate && card.hasStart === false) return false
    if (decision === D.skip) return card.isSeriesSlot
    return true
  })
}

/** Review Decisions that write Catch Up Attention State; the rest act through Task truth. */
export function reviewAttentionWriteFromDecision(decision: ReviewDecision): CatchUpAttentionReason | undefined {
  if (decision === D.today) return CATCH_UP_ATTENTION_REASON.do
  if (decision === D.delay) return CATCH_UP_ATTENTION_REASON.delay
  if (decision === D.keep) return CATCH_UP_ATTENTION_REASON.keep
  return undefined
}

/** A Review time as a local wall clock. */
export type ReviewTime = { hour: number; minute: number }

/** Weekly review time; `weekday` is ISO, 1 = Monday … 7 = Sunday, as in Reminders. */
export type WeeklyReviewTime = ReviewTime & { weekday: number }

/** When each Review kind comes into season: a user setting (ADR-0032). */
export type ReviewTimes = {
  startTheDay: ReviewTime
  closeOut: ReviewTime
  weeklyReview: WeeklyReviewTime
}

export const DEFAULT_REVIEW_TIMES: ReviewTimes = {
  startTheDay: { hour: 9, minute: 0 },
  closeOut: { hour: 17, minute: 0 },
  weeklyReview: { weekday: 5, hour: 17, minute: 0 },
}

/** Review times as stored on the user: any kind may be missing. */
export type SavedReviewTimes = Partial<ReviewTimes> | null | undefined

/** Missing kinds read as their default. */
export function resolveReviewTimes(saved: SavedReviewTimes): ReviewTimes {
  return {
    startTheDay: saved?.startTheDay ?? DEFAULT_REVIEW_TIMES.startTheDay,
    closeOut: saved?.closeOut ?? DEFAULT_REVIEW_TIMES.closeOut,
    weeklyReview: saved?.weeklyReview ?? DEFAULT_REVIEW_TIMES.weeklyReview,
  }
}

const isIntegerIn = (value: unknown, min: number, max: number): boolean =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max

export function isValidReviewTime(time: ReviewTime): boolean {
  return isIntegerIn(time.hour, 0, 23) && isIntegerIn(time.minute, 0, 59)
}

export function isValidWeeklyReviewTime(time: WeeklyReviewTime): boolean {
  return isValidReviewTime(time) && isIntegerIn(time.weekday, 1, 7)
}

/** How a Review ended; both record its Review completion. */
export const REVIEW_COMPLETION_OUTCOME = {
  finished: 'finished',
  dismissed: 'dismissed',
} as const

export type ReviewCompletionOutcome = (typeof REVIEW_COMPLETION_OUTCOME)[keyof typeof REVIEW_COMPLETION_OUTCOME]

/** The last finish or dismiss of one Review kind, as clients read it for the in-season rule. */
export type ReviewCompletion = { kind: ReviewKind; completedAt: number }

/**
 * Weekly review sections (ADR-0032). A section is one entry in {@link WEEKLY_REVIEW_SECTIONS}
 * plus its card source.
 */
export const WEEKLY_REVIEW_SECTION = {
  noDate: 'noDate',
  staleLists: 'staleLists',
  missedHabitTargets: 'missedHabitTargets',
  pausedSeries: 'pausedSeries',
} as const

export type WeeklyReviewSection = (typeof WEEKLY_REVIEW_SECTION)[keyof typeof WEEKLY_REVIEW_SECTION]

export function parseWeeklyReviewSection(raw: unknown): WeeklyReviewSection | undefined {
  return parseClosed(WEEKLY_REVIEW_SECTION, raw)
}

/** What a Paused Series card offers. `resume` (Re-enable) and `archive` are the dedicated Series writes. */
export const PAUSED_SERIES_DECISION = {
  resume: 'resume',
  archive: 'archive',
  keep: 'keep',
} as const

export type PausedSeriesDecision = (typeof PAUSED_SERIES_DECISION)[keyof typeof PAUSED_SERIES_DECISION]

/**
 * What a Stale List card offers (ADR-0033). `open` goes to the List and `keep` writes nothing;
 * `archive` and `markCollection` are the List owner's existing List archive and List kind writes.
 */
export const STALE_LIST_DECISION = {
  open: 'open',
  archive: 'archive',
  markCollection: 'markCollection',
  keep: 'keep',
} as const

export type StaleListDecision = (typeof STALE_LIST_DECISION)[keyof typeof STALE_LIST_DECISION]

export function parseStaleListDecision(raw: unknown): StaleListDecision | undefined {
  return parseClosed(STALE_LIST_DECISION, raw)
}

/** Stale List decisions only a List owner may take. */
export const STALE_LIST_OWNER_DECISIONS: readonly StaleListDecision[] = [
  STALE_LIST_DECISION.archive,
  STALE_LIST_DECISION.markCollection,
]

/** A `tasks` List is stale in the Weekly review after this many days without List last activity (ADR-0033). */
export const WEEKLY_REVIEW_STALE_LIST_DAYS = 14

const STALE_LIST_DAY_MS = 24 * 60 * 60 * 1000

/** Whole days since a List's last activity, as a Stale List card shows it. */
export const staleListDaysSinceActivity = (lastActivityAt: number, nowMs: number): number =>
  Math.max(0, Math.floor((nowMs - lastActivityAt) / STALE_LIST_DAY_MS))

/** "No activity for 23 days", the line under a Stale List card's name. */
export const staleListQuietLabel = (lastActivityAt: number, nowMs: number): string => {
  const days = staleListDaysSinceActivity(lastActivityAt, nowMs)
  return `No activity for ${days} ${days === 1 ? 'day' : 'days'}`
}

/**
 * What a Missed Habit targets card offers. `lowerTarget` is the Habit edit with a chosen lower
 * target; `end` is the Habit Pause write, labelled End.
 */
export const MISSED_HABIT_TARGET_DECISION = {
  keep: 'keep',
  lowerTarget: 'lowerTarget',
  end: 'end',
} as const

export type MissedHabitTargetDecision = (typeof MISSED_HABIT_TARGET_DECISION)[keyof typeof MISSED_HABIT_TARGET_DECISION]

export function parseMissedHabitTargetDecision(raw: unknown): MissedHabitTargetDecision | undefined {
  return parseClosed(MISSED_HABIT_TARGET_DECISION, raw)
}

/** A decision on any Weekly review card: a Task card's Review Decision or a section's own. */
export type WeeklyReviewDecision = ReviewDecision | PausedSeriesDecision | StaleListDecision | MissedHabitTargetDecision

export type WeeklyReviewSectionDefinition = {
  section: WeeklyReviewSection
  label: string
  /** Cards one session takes from this section; undefined is no cap. */
  sessionCap?: number
  /** What the section's cards offer, in button order; a card may narrow it. */
  decisions: readonly WeeklyReviewDecision[]
}

export const WEEKLY_REVIEW_NO_DATE_CAP = 15

/** The Weekly review sections in order. Adding a section is one entry. */
export const WEEKLY_REVIEW_SECTIONS: readonly WeeklyReviewSectionDefinition[] = [
  {
    section: WEEKLY_REVIEW_SECTION.noDate,
    label: 'No date',
    sessionCap: WEEKLY_REVIEW_NO_DATE_CAP,
    decisions: [D.pickDate, D.clearDate, D.keep, D.done, D.archive],
  },
  {
    section: WEEKLY_REVIEW_SECTION.staleLists,
    label: 'Stale Lists',
    decisions: [
      STALE_LIST_DECISION.open,
      STALE_LIST_DECISION.archive,
      STALE_LIST_DECISION.markCollection,
      STALE_LIST_DECISION.keep,
    ],
  },
  {
    section: WEEKLY_REVIEW_SECTION.missedHabitTargets,
    label: 'Missed Habit targets',
    decisions: [
      MISSED_HABIT_TARGET_DECISION.keep,
      MISSED_HABIT_TARGET_DECISION.lowerTarget,
      MISSED_HABIT_TARGET_DECISION.end,
    ],
  },
  {
    section: WEEKLY_REVIEW_SECTION.pausedSeries,
    label: 'Paused Series',
    decisions: [PAUSED_SERIES_DECISION.resume, PAUSED_SERIES_DECISION.archive, PAUSED_SERIES_DECISION.keep],
  },
]

const sectionDecisions = (section: WeeklyReviewSection): readonly WeeklyReviewDecision[] =>
  find(WEEKLY_REVIEW_SECTIONS, (entry) => entry.section === section)?.decisions ?? []

/**
 * A No date card's decisions for the viewer: the section's set cut by {@link reviewDecisionsForCard}.
 * `clearDate` shows only where a start exists; a teammate's Task offers only keep and done.
 */
export function noDateCardDecisions(card: { isOwner: boolean; hasStart: boolean }): ReviewDecision[] {
  const allowed = reviewDecisionsForCard(REVIEW_KIND.weeklyReview, {
    isOwner: card.isOwner,
    isSeries: false,
    isSeriesSlot: false,
    hasStart: card.hasStart,
  })
  return filter(sectionDecisions(WEEKLY_REVIEW_SECTION.noDate), (decision): decision is ReviewDecision =>
    includes(allowed, decision),
  )
}

/** A Paused Series card's decisions: its card source admits only Series the viewer owns. */
export function pausedSeriesCardDecisions(): PausedSeriesDecision[] {
  return filter(sectionDecisions(WEEKLY_REVIEW_SECTION.pausedSeries), (decision): decision is PausedSeriesDecision =>
    includes(values(PAUSED_SERIES_DECISION), decision),
  )
}

/** A Stale List card's decisions: open and keep for anyone, archive and mark as Collection for a List owner. */
export function staleListCardDecisions(card: { isOwner: boolean }): StaleListDecision[] {
  return filter(
    sectionDecisions(WEEKLY_REVIEW_SECTION.staleLists),
    (decision): decision is StaleListDecision =>
      includes(values(STALE_LIST_DECISION), decision) &&
      (card.isOwner || !includes(STALE_LIST_OWNER_DECISIONS, decision)),
  )
}
/**
 * A Missed Habit targets card's decisions: its card source admits only Habits the viewer owns.
 * `lowerTarget` needs room below the target, so a target of 1 offers keep and end.
 */
export function missedHabitTargetCardDecisions(card: { target: number }): MissedHabitTargetDecision[] {
  return filter(
    sectionDecisions(WEEKLY_REVIEW_SECTION.missedHabitTargets),
    (decision): decision is MissedHabitTargetDecision =>
      includes(values(MISSED_HABIT_TARGET_DECISION), decision) &&
      (decision !== MISSED_HABIT_TARGET_DECISION.lowerTarget || card.target > 1),
  )
}

/** Why a lower target is refused, or undefined when `next` is a whole number from 1 to below `current`. */
export function lowerHabitTargetRefusal(current: number, next: number): string | undefined {
  if (!Number.isInteger(next) || next < 1) return 'The new target must be a whole number of at least 1'
  if (next >= current) return `The new target must be lower than ${current}`
  return undefined
}
