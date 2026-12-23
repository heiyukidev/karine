import { find, fromPairs, get, isString, lowerFirst, map, min, sortBy, split, toLower } from 'lodash'
import { DateTime } from 'luxon'
import type { CalendarPeriodFreq, CalendarPeriodRule, HabitPhase } from './habit'

export type HabitLedgerVerb = 'end' | 'resume' | 'archive' | 'restore'

export const HABIT_LEDGER_VERB_LABELS: Record<HabitLedgerVerb, string> = {
  end: 'End',
  resume: 'Resume',
  archive: 'Archive',
  restore: 'Restore',
}

const HABIT_LEDGER_VERBS_BY_PHASE: Record<HabitPhase, HabitLedgerVerb[]> = {
  active: ['end', 'archive'],
  ended: ['resume', 'archive'],
  archived: ['restore'],
}

export const HABIT_LEDGER_PHASE_LABELS: Record<HabitPhase, string> = {
  active: '',
  ended: 'Ended',
  archived: 'Archived',
}

export const habitLedgerVerbs = (phase: HabitPhase): HabitLedgerVerb[] => HABIT_LEDGER_VERBS_BY_PHASE[phase]

export const habitLedgerCanCheck = (phase: HabitPhase): boolean => phase === 'active'

export const HABIT_PERIOD_CHOICES: Array<{ rrule: string; label: string }> = [
  { rrule: 'FREQ=DAILY;INTERVAL=1', label: 'Day' },
  { rrule: 'FREQ=WEEKLY;INTERVAL=1', label: 'Week' },
  { rrule: 'FREQ=MONTHLY;INTERVAL=1', label: 'Month' },
  { rrule: 'FREQ=YEARLY;INTERVAL=1', label: 'Year' },
]

const CURRENT_PERIOD_TITLE: Record<CalendarPeriodFreq, string> = {
  daily: 'Today',
  weekly: 'This week',
  monthly: 'This month',
  yearly: 'This year',
}

const PAST_PERIOD_TITLE: Record<CalendarPeriodFreq, (start: DateTime) => string> = {
  daily: (start) => start.toFormat('ccc d LLL'),
  weekly: (start) => `Week of ${start.toFormat('d LLL')}`,
  monthly: (start) => start.toFormat('LLLL yyyy'),
  yearly: (start) => start.toFormat('yyyy'),
}

const periodRuleOf = (rrule: string): CalendarPeriodRule => {
  const parts = fromPairs(map(split(rrule, ';'), (part) => split(part, '=')))
  return { freq: toLower(get(parts, 'FREQ')) as CalendarPeriodFreq, interval: Number(get(parts, 'INTERVAL', 1)) }
}

const PERIOD_UNIT: Record<CalendarPeriodFreq, string> = {
  daily: 'days',
  weekly: 'weeks',
  monthly: 'months',
  yearly: 'years',
}

/** The period choices for a Habit's edit: the plain ones, plus its own when it spans several ("2 weeks"). */
export const habitPeriodChoices = (rrule: string): Array<{ rrule: string; label: string }> => {
  if (find(HABIT_PERIOD_CHOICES, { rrule })) return HABIT_PERIOD_CHOICES
  const rule = periodRuleOf(rrule)
  return [...HABIT_PERIOD_CHOICES, { rrule, label: `${rule.interval} ${PERIOD_UNIT[rule.freq]}` }]
}

const isSimplePeriod = (rule: CalendarPeriodRule): boolean => rule.interval === 1 && rule.freq in CURRENT_PERIOD_TITLE

export type HabitPeriodTitleInput = {
  rrule: string
  timezone: string
  startMs: number
  currentStartMs: number
}

export const habitPeriodTitle = ({ rrule, timezone, startMs, currentStartMs }: HabitPeriodTitleInput): string => {
  const rule = periodRuleOf(rrule)
  const start = DateTime.fromMillis(startMs, { zone: timezone })
  if (!isSimplePeriod(rule)) {
    return startMs === currentStartMs ? 'This period' : `From ${start.toFormat('d LLL yyyy')}`
  }
  return startMs === currentStartMs ? CURRENT_PERIOD_TITLE[rule.freq] : PAST_PERIOD_TITLE[rule.freq](start)
}

export type HabitLedgerLineInput = {
  rrule: string
  timezone: string
  count: number
  target: number
  periodStartMs: number
}

export const habitLedgerLine = (row: HabitLedgerLineInput): string => {
  const period = habitPeriodTitle({
    rrule: row.rrule,
    timezone: row.timezone,
    startMs: row.periodStartMs,
    currentStartMs: row.periodStartMs,
  })
  return `${row.count}/${row.target} ${lowerFirst(period)}`
}

export type MissedHabitTargetLabelInput = HabitLedgerLineInput & { periodEndMs: number }

const missedPeriodPhrase = (rule: CalendarPeriodRule, start: DateTime, end: DateTime, now: DateTime): string => {
  if (rule.freq === 'daily' && rule.interval === 1) {
    return start.hasSame(now.minus({ days: 1 }), 'day') ? 'yesterday' : `on ${start.toFormat('ccc d LLL')}`
  }
  if (rule.freq === 'weekly' && rule.interval === 1) return `in the week of ${start.toFormat('d LLL')}`
  if (rule.freq === 'monthly' && rule.interval === 1) return `in ${start.toFormat('LLLL')}`
  if (rule.freq === 'monthly') return `in ${start.toFormat('LLL')}–${end.toFormat('LLL')}`
  if (rule.freq === 'yearly' && rule.interval === 1) return `in ${start.toFormat('yyyy')}`
  if (rule.freq === 'yearly') return `in ${start.toFormat('yyyy')}–${end.toFormat('yyyy')}`
  return start.hasSame(end, 'month')
    ? `in ${start.toFormat('d')}–${end.toFormat('d LLL')}`
    : `in ${start.toFormat('d LLL')}–${end.toFormat('d LLL')}`
}

/**
 * A Missed Habit targets card's line, naming the finished period in the Habit's timezone:
 * "1 of 3 yesterday", "1 of 3 in the week of 19 Oct", "1 of 4 in October", "1 of 2 in Jul–Sep",
 * "1 of 12 in 2025".
 */
export const missedHabitTargetLabel = (card: MissedHabitTargetLabelInput, nowMs: number): string => {
  const zone = { zone: card.timezone }
  const phrase = missedPeriodPhrase(
    periodRuleOf(card.rrule),
    DateTime.fromMillis(card.periodStartMs, zone),
    DateTime.fromMillis(card.periodEndMs, zone),
    DateTime.fromMillis(nowMs, zone),
  )
  return `${card.count} of ${card.target} ${phrase}`
}

export const habitLedgerPastTarget = (row: Pick<HabitLedgerLineInput, 'count' | 'target'>): boolean =>
  row.count > row.target

const CHECK_SOURCE_CAPTIONS: Record<string, string> = {
  done: 'Done',
  addToPeriod: 'Added to period',
}

export type HabitHistoryCheckInput = {
  at: number
  source: { kind: string }
  reversedAt?: number
}

export const habitCheckCaption = (check: HabitHistoryCheckInput, timezone: string): string => {
  const when = DateTime.fromMillis(check.at, { zone: timezone }).toFormat('ccc d LLL · HH:mm')
  const what = check.reversedAt !== undefined ? 'Undone' : get(CHECK_SOURCE_CAPTIONS, check.source.kind, 'Checked')
  return `${when} · ${what}`
}

const HABIT_LEDGER_PHASE_ORDER: Record<HabitPhase, number> = { active: 0, ended: 1, archived: 2 }

/** Live Habits first, then Ended, then Archived, each in the ledger's own order, so history never buries a live Habit. */
export const orderHabitLedgerRows = <T extends { phase: HabitPhase }>(rows: T[]): T[] =>
  sortBy(rows, (row) => HABIT_LEDGER_PHASE_ORDER[row.phase])

/** First instant after the earliest open period, when a subscribed ledger must re-query. */
export const habitLedgerNextRolloverMs = (rows: Array<{ periodEndMs: number }>): number | undefined => {
  const earliest = min(map(rows, 'periodEndMs'))
  return earliest === undefined ? undefined : earliest + 1
}

const HABIT_LEDGER_REFUSAL_COPY: Record<string, string> = {
  phase_ended: 'This habit has ended. Resume it to check in.',
  phase_archived: 'This habit is archived. Restore it to check in.',
  future_period: 'That period has not started yet.',
  not_period_start: 'Pick the start of a period.',
  no_counting_check: 'Nothing to undo in this period.',
  already_reversed: 'That check is already undone.',
  missing_check: 'That check is no longer on this habit.',
  habit_rrule_not_a_period: 'Pick a day, week, month, or year.',
  habit_target_not_positive: 'The target must be a whole number of at least 1.',
  habit_title_empty: 'Give the habit a name.',
  habit_timezone_invalid: 'Your timezone is not recognised.',
  habit_phase_transition_refused: 'That change is not available for this habit now.',
  habit_link_duplicate: 'This task is already linked to that habit.',
  habit_link_google_task: 'A task synced from Google Calendar cannot link a habit.',
  habit_link_other_org: 'That habit is in another organization.',
}

export const HABIT_LEDGER_ALERT_TITLE = 'Habit'

const HABIT_LEDGER_ERROR_FALLBACK = 'Unable to update this habit'

export const habitLedgerErrorMessage = (error: unknown): string => {
  const code = get(error, 'data')
  if (isString(code)) return get(HABIT_LEDGER_REFUSAL_COPY, code, HABIT_LEDGER_ERROR_FALLBACK)
  return HABIT_LEDGER_ERROR_FALLBACK
}
