import { filter, find, findIndex, includes, map, reduce, size, slice, some } from 'lodash'
import {
  WEEKLY_REVIEW_SECTIONS,
  type WeeklyReviewSection,
  type WeeklyReviewSectionDefinition,
} from '@karine/types/catch-up'

export type WeeklyReviewCard = { _id: string }

/** The cards each section's source offers now. A section the source leaves out has none. */
export type WeeklyReviewSource<T extends WeeklyReviewCard = WeeklyReviewCard> = Partial<
  Record<WeeklyReviewSection, { cards: T[] }>
>

/**
 * One Weekly review session. A section admits cards up to its session cap and never refills past it,
 * so a keep that drops a card from the reactive source does not pull in the next one.
 */
export type WeeklyReviewSession = {
  admitted: Readonly<Partial<Record<WeeklyReviewSection, readonly string[]>>>
  handled: ReadonlySet<string>
  skipped: ReadonlySet<WeeklyReviewSection>
}

export const createWeeklyReviewSession = (): WeeklyReviewSession => ({
  admitted: {},
  handled: new Set(),
  skipped: new Set(),
})

const admittedIn = (session: WeeklyReviewSession, section: WeeklyReviewSection): readonly string[] =>
  session.admitted[section] ?? []

/** Admits each section's new cards in source order, up to its session cap. Returns the same session when nothing changes. */
export function admitWeeklyReviewCards<T extends WeeklyReviewCard>(
  session: WeeklyReviewSession,
  source: WeeklyReviewSource<T>,
  sections: readonly WeeklyReviewSectionDefinition[] = WEEKLY_REVIEW_SECTIONS,
): WeeklyReviewSession {
  let changed = false
  const admitted = reduce(
    sections,
    (acc, { section, sessionCap }) => {
      const current = admittedIn(session, section)
      const room = sessionCap === undefined ? Infinity : sessionCap - current.length
      const fresh = filter(
        map(source[section]?.cards ?? [], (card) => String(card._id)),
        (id) => !includes(current, id),
      )
      const taken = room === Infinity ? fresh : slice(fresh, 0, Math.max(0, room))
      if (taken.length > 0) changed = true
      acc[section] = taken.length > 0 ? [...current, ...taken] : current
      return acc
    },
    {} as Partial<Record<WeeklyReviewSection, readonly string[]>>,
  )
  return changed ? { ...session, admitted } : session
}

/** Marks a card decided; it leaves the stack at once, before its write lands. */
export const handleWeeklyReviewCard = (session: WeeklyReviewSession, cardId: string): WeeklyReviewSession => ({
  ...session,
  handled: new Set([...session.handled, String(cardId)]),
})

/** Puts a card back after its write failed. */
export const unhandleWeeklyReviewCard = (session: WeeklyReviewSession, cardId: string): WeeklyReviewSession => ({
  ...session,
  handled: new Set(filter([...session.handled], (id) => id !== String(cardId))),
})

/** Skips the rest of a section; the review goes on to the next one. */
export const skipWeeklyReviewSection = (
  session: WeeklyReviewSession,
  section: WeeklyReviewSection,
): WeeklyReviewSession => ({ ...session, skipped: new Set([...session.skipped, section]) })

export type WeeklyReviewSectionProgress<T extends WeeklyReviewCard = WeeklyReviewCard> = {
  section: WeeklyReviewSection
  label: string
  /** Cards this session admitted from the section. */
  total: number
  /** Admitted cards no longer waiting: decided here or gone from the source. */
  doneCount: number
  remaining: T[]
  skipped: boolean
  /** No card waits: every card is done, or the section was skipped. */
  complete: boolean
}

export type WeeklyReviewView<T extends WeeklyReviewCard = WeeklyReviewCard> = {
  sections: WeeklyReviewSectionProgress<T>[]
  /** The section the review is on, or undefined once every section is complete. */
  current: WeeklyReviewSectionProgress<T> | undefined
  currentCard: T | undefined
  /** 1-based position of the current section among all sections. */
  sectionIndex: number
  sectionCount: number
  /** 1-based position of the current card in its section; 0 without one. */
  cardIndex: number
  /** "3 of 15" for the current section; empty without one. */
  progressLabel: string
  /** Any card was admitted this session. */
  hasCards: boolean
  /** Every section is complete. */
  finished: boolean
}

export function weeklyReviewView<T extends WeeklyReviewCard>(
  session: WeeklyReviewSession,
  source: WeeklyReviewSource<T>,
  sections: readonly WeeklyReviewSectionDefinition[] = WEEKLY_REVIEW_SECTIONS,
): WeeklyReviewView<T> {
  const progress = map(sections, ({ section, label }): WeeklyReviewSectionProgress<T> => {
    const admitted = admittedIn(session, section)
    const cards = source[section]?.cards ?? []
    const remaining = filter(
      map(admitted, (id) => find(cards, (card) => String(card._id) === id)),
      (card): card is T => card !== undefined && !session.handled.has(String(card._id)),
    )
    const skipped = session.skipped.has(section)
    return {
      section,
      label,
      total: admitted.length,
      doneCount: admitted.length - remaining.length,
      remaining,
      skipped,
      complete: skipped || remaining.length === 0,
    }
  })
  const currentIndex = findIndex(progress, (entry) => !entry.complete)
  const current = currentIndex >= 0 ? progress[currentIndex] : undefined
  const cardIndex = current ? current.doneCount + 1 : 0
  return {
    sections: progress,
    current,
    currentCard: current?.remaining[0],
    sectionIndex: current ? currentIndex + 1 : 0,
    sectionCount: size(sections),
    cardIndex,
    progressLabel: current ? `${cardIndex} of ${current.total}` : '',
    hasCards: some(progress, (entry) => entry.total > 0),
    finished: current === undefined,
  }
}

/** The review finishes once it had cards and none waits; an empty review is dismissed, not finished. */
export const weeklyReviewShouldFinish = (view: Pick<WeeklyReviewView, 'finished' | 'hasCards'>): boolean =>
  view.finished && view.hasCards
