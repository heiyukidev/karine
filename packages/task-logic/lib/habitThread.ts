import { concat, filter, get, includes, last, map, orderBy } from 'lodash'
import { DateTime } from 'luxon'

/** Which side of a Habit link the thread is read from: Task edit or the Habit's ledger history. */
export type HabitThreadHost = 'task' | 'habit'

/** A Habit link. `title` names the other side: the Habit on a Task, the Task on a Habit. */
export type HabitThreadLinkInput = {
  _id: string
  linkedAt: number
  counting: boolean
  title: string | null
}

/** A Habit check. On a Task every check came from its Complete and `title` is the Habit; on a Habit, `title` is the Task behind a Complete. */
export type HabitThreadCheckInput = {
  _id: string
  habitId: string
  at: number
  source: { kind: string }
  reversedAt?: number
  title?: string | null
}

export type HabitThreadEntry =
  | { kind: 'link'; id: string; at: number; when: string; what: string; standing: string; counting: boolean }
  | {
      kind: 'check'
      id: string
      habitId: string
      at: number
      when: string
      what: string
      standing: string
      counts: boolean
    }

const WHEN_FORMAT = 'ccc d LLL · HH:mm'

const HABIT_SIDE_SOURCES: Record<string, string> = {
  done: 'Done',
  addToPeriod: 'Added to period',
}

const when = (atMs: number, timezone: string) => DateTime.fromMillis(atMs, { zone: timezone }).toFormat(WHEN_FORMAT)

const linkEntry = (link: HabitThreadLinkInput, host: HabitThreadHost, timezone: string): HabitThreadEntry => ({
  kind: 'link',
  id: link._id,
  at: link.linkedAt,
  when: when(link.linkedAt, timezone),
  what: `Linked ${link.title ?? (host === 'task' ? 'a habit' : 'a task')}`,
  standing: link.counting ? 'Counts' : 'Does not count',
  counting: link.counting,
})

const checkSource = (check: HabitThreadCheckInput, host: HabitThreadHost): string => {
  if (host === 'task') return `Complete · ${check.title ?? 'Habit'}`
  if (check.source.kind === 'taskComplete') return `Complete of ${check.title ?? 'a task'}`
  return get(HABIT_SIDE_SOURCES, check.source.kind, 'Checked')
}

const checkEntry = (check: HabitThreadCheckInput, host: HabitThreadHost, timezone: string): HabitThreadEntry => {
  const counts = check.reversedAt === undefined
  return {
    kind: 'check',
    id: check._id,
    habitId: check.habitId,
    at: check.at,
    when: when(check.at, timezone),
    what: checkSource(check, host),
    standing: counts ? 'Counts' : 'Undone · does not count',
    counts,
  }
}

/** One log, newest first: each link and each check, in time order. A link sorts below a check at the same instant. */
export const habitThreadEntries = (input: {
  host: HabitThreadHost
  links: HabitThreadLinkInput[]
  checks: HabitThreadCheckInput[]
  timezone: string
}): HabitThreadEntry[] =>
  orderBy(
    concat(
      map(input.links, (link) => linkEntry(link, input.host, input.timezone)),
      map(input.checks, (check) => checkEntry(check, input.host, input.timezone)),
    ),
    ['at', (entry) => (entry.kind === 'check' ? 1 : 0)],
    ['desc', 'desc'],
  )

export type HabitThreadPeriodInput = {
  startMs: number
  endMs: number
  count: number
  checks: HabitThreadCheckInput[]
}

export type HabitThreadPeriod = {
  startMs: number
  endMs: number
  count: number
  entries: HabitThreadEntry[]
}

/**
 * The Habit's history periods, newest first, with each link placed in the period it was made in.
 * A link older than the oldest period shown sits at the bottom of that period, so it stays visible.
 */
export const habitThreadPeriods = (input: {
  periods: HabitThreadPeriodInput[]
  links: HabitThreadLinkInput[]
  timezone: string
}): HabitThreadPeriod[] => {
  const oldestStartMs = last(input.periods)?.startMs
  return map(input.periods, (period, index) => {
    const isOldest = index === input.periods.length - 1
    const links = filter(
      input.links,
      (link) =>
        (link.linkedAt >= period.startMs && link.linkedAt <= period.endMs) ||
        (isOldest && oldestStartMs !== undefined && link.linkedAt < oldestStartMs),
    )
    return {
      startMs: period.startMs,
      endMs: period.endMs,
      count: period.count,
      entries: habitThreadEntries({ host: 'habit', links, checks: period.checks, timezone: input.timezone }),
    }
  })
}

/** Habits the Task can still link: not archived and not already linked. */
export const habitsToLink = <Habit extends { _id: string; phase: string }>(
  habits: Habit[],
  linkedHabitIds: string[],
): Habit[] => filter(habits, (habit) => habit.phase !== 'archived' && !includes(linkedHabitIds, habit._id))
