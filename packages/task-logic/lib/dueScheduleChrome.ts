import { addLocalDays, atLocalTime, startOfLocalDay } from '@karine/datetime'
import { getRecurrenceDisplayText } from '@karine/recurrence/display'
import { DateTime } from 'luxon'
import { compact, concat, get, includes, map, range, some, toLower, toUpper, trim } from 'lodash'
import { parseCaptureTitle } from './captureNlp'
import { OVERLAY_DUE_CLEAR_PHRASES, OVERLAY_DUE_EXTRA_HEADS } from './duePhrases'
import { computeDateContext, formatDuePropertyRow, isDayLevelDue, toDueTimeMs } from './dueScheduling'

export type DueScheduleClock = {
  readonly nowMs: number
  readonly timezone: string
}

export type DueSchedulePresetKey = 'today' | 'tomorrow' | 'weekend' | 'nextWeek' | 'none'

export type DueSchedulePreset = {
  key: DueSchedulePresetKey
  label: string
  hint: string
  dueTimeMs: number | null
}

export type DueScheduleSuggestion = {
  id: string
  title: string
  subtitle: string
  dueTimeMs: number | null
  recurrenceRrule: string | null
  kind: 'nlp' | 'preset'
}

export type DueScheduleRecurrenceChoice = {
  id: string
  label: string
  recurrenceRrule: string | null
}

export type DueScheduleMonthCell = {
  dayStartMs: number
  day: number
  inMonth: boolean
  isToday: boolean
}

export type DueScheduleMonth = {
  heading: string
  weekdays: readonly string[]
  cells: DueScheduleMonthCell[]
  previousMonthAnchorMs: number
  nextMonthAnchorMs: number
}

export type DueScheduleParse = {
  dueTimeMs: number | null
  recurrenceRrule: string | null
  label: string
}

export type DueScheduleFormValues = {
  hasDueDate: boolean
  dueDate: Date
  dueTime: Date
  recurrenceRrule: string | null
}

export const DUE_SCHEDULE_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const

function localDay(ms: number, timezone: string): DateTime {
  return DateTime.fromMillis(ms, { zone: timezone }).startOf('day')
}

function thisWeekendStartMs(nowMs: number, timezone: string): number {
  const today = localDay(nowMs, timezone)
  if (today.weekday === 6 || today.weekday === 7) return today.toMillis()
  return today.plus({ days: 6 - today.weekday }).toMillis()
}

function nextMondayStartMs(nowMs: number, timezone: string): number {
  const today = localDay(nowMs, timezone)
  const delta = (1 - today.weekday + 7) % 7 || 7
  return today.plus({ days: delta }).toMillis()
}

function overlayTimeFromDue(dueTimeMs: number | null, timezone: string): { hour: number; minute: number } | null {
  if (dueTimeMs == null || isDayLevelDue(dueTimeMs, timezone)) return null
  const dt = DateTime.fromMillis(dueTimeMs, { zone: timezone })
  return { hour: dt.hour, minute: dt.minute }
}

function withKeptTime(dayStartMs: number, currentDueTimeMs: number | null, timezone: string): number {
  const wall = overlayTimeFromDue(currentDueTimeMs, timezone)
  if (!wall) return dayStartMs
  return atLocalTime(dayStartMs, timezone, wall)
}

function applyWallClock(dayStartMs: number, wall: { hour: number; minute: number }, timezone: string): number {
  if (wall.hour === 0 && wall.minute === 0) return dayStartMs
  return atLocalTime(dayStartMs, timezone, wall)
}

function parseOverlayTime(query: string): { hour: number; minute: number } | null {
  const text = toLower(query)
  const withMeridiem = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/.exec(text)
  if (withMeridiem) {
    let hour = Number(withMeridiem[1])
    const minute = withMeridiem[2] ? Number(withMeridiem[2]) : 0
    const meridiem = withMeridiem[3]
    if (hour < 1 || hour > 12 || minute > 59) return null
    if (meridiem === 'am') {
      if (hour === 12) hour = 0
    } else if (hour !== 12) {
      hour += 12
    }
    return { hour, minute }
  }
  const twentyFour = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(text)
  if (!twentyFour) return null
  return { hour: Number(twentyFour[1]), minute: Number(twentyFour[2]) }
}

function isClearQuery(query: string): boolean {
  const text = toLower(trim(query))
  return some(OVERLAY_DUE_CLEAR_PHRASES, (phrase) => text === phrase) || /\bno date\b/.test(text)
}

function isWeekendQuery(query: string): boolean {
  const text = toLower(query)
  return some(OVERLAY_DUE_EXTRA_HEADS, (head) => includes(head, 'weekend')) && /\bweekend\b/.test(text)
}

function isTonightQuery(query: string): boolean {
  const text = toLower(query)
  return some(OVERLAY_DUE_EXTRA_HEADS, (head) => head === 'tonight') && /\btonight\b/.test(text)
}

const TONIGHT_WALL = { hour: 20, minute: 0 }

function formatParseLabel(dueTimeMs: number | null, recurrenceRrule: string | null, clock: DueScheduleClock): string {
  if (dueTimeMs == null) return 'No date'
  const summary = formatDuePropertyRow(dueTimeMs, computeDateContext(clock))
  return recurrenceRrule ? `${summary} · Repeat` : summary
}

export function formatDueScheduleCurrent(args: {
  dueTimeMs: number | null
  recurrenceRrule: string | null
  clock: DueScheduleClock
}): string {
  const dueTimeMs = get(args, 'dueTimeMs')
  if (dueTimeMs == null) return 'No date'
  const clock = get(args, 'clock')
  const summary = formatDuePropertyRow(dueTimeMs, computeDateContext(clock))
  const rrule = trim(get(args, 'recurrenceRrule') ?? '')
  const recurrenceLabel = rrule
    ? getRecurrenceDisplayText({ rrule, timezone: get(clock, 'timezone'), isActive: true })
    : ''
  return recurrenceLabel ? `${summary} · ${recurrenceLabel}` : summary
}

export function isDueScheduleRecurrenceSelected(
  choice: DueScheduleRecurrenceChoice,
  currentRecurrenceRrule: string | null,
): boolean {
  return toUpper(trim(get(choice, 'recurrenceRrule') ?? '')) === toUpper(trim(currentRecurrenceRrule ?? ''))
}

export function parseDueScheduleQuery(args: { query: string; clock: DueScheduleClock }): DueScheduleParse | null {
  const query = trim(get(args, 'query'))
  if (!query) return null
  const clock = get(args, 'clock')
  const timezone = get(clock, 'timezone')
  const nowMs = get(clock, 'nowMs')
  const todayStartMs = startOfLocalDay(nowMs, timezone)
  let overlayTime = parseOverlayTime(query)

  if (isClearQuery(query)) {
    return { dueTimeMs: null, recurrenceRrule: null, label: 'No date' }
  }

  const captured = parseCaptureTitle(query, [], { now: nowMs, timezone })
  const recurrenceRrule = captured.recurrenceRrule ?? null

  let dayStartMs: number | null = null
  if (isWeekendQuery(query)) {
    dayStartMs = thisWeekendStartMs(nowMs, timezone)
  } else if (isTonightQuery(query)) {
    dayStartMs = todayStartMs
    if (!overlayTime) overlayTime = TONIGHT_WALL
  } else if (captured.dueTimeMs != null) {
    dayStartMs = startOfLocalDay(captured.dueTimeMs, timezone)
  } else if (overlayTime || recurrenceRrule) {
    dayStartMs = todayStartMs
  }

  if (dayStartMs == null) return null

  const dueTimeMs = overlayTime ? applyWallClock(dayStartMs, overlayTime, timezone) : dayStartMs
  return {
    dueTimeMs,
    recurrenceRrule,
    label: formatParseLabel(dueTimeMs, recurrenceRrule, clock),
  }
}

export function planDueSchedulePresets(clock: DueScheduleClock): DueSchedulePreset[] {
  const timezone = get(clock, 'timezone')
  const nowMs = get(clock, 'nowMs')
  const today = startOfLocalDay(nowMs, timezone)
  const tomorrow = addLocalDays(nowMs, 1, timezone)
  const weekend = thisWeekendStartMs(nowMs, timezone)
  const nextWeek = nextMondayStartMs(nowMs, timezone)
  return [
    { key: 'today', label: 'Today', hint: localDay(today, timezone).toFormat('ccc'), dueTimeMs: today },
    { key: 'tomorrow', label: 'Tomorrow', hint: localDay(tomorrow, timezone).toFormat('ccc'), dueTimeMs: tomorrow },
    {
      key: 'weekend',
      label: 'This weekend',
      hint: localDay(weekend, timezone).toFormat('ccc'),
      dueTimeMs: weekend,
    },
    {
      key: 'nextWeek',
      label: 'Next week',
      hint: localDay(nextWeek, timezone).toFormat('ccc d LLL'),
      dueTimeMs: nextWeek,
    },
    { key: 'none', label: 'No date', hint: '', dueTimeMs: null },
  ]
}

export function planDueScheduleSuggestions(args: {
  query: string
  clock: DueScheduleClock
  currentDueTimeMs: number | null
  currentRecurrenceRrule: string | null
}): DueScheduleSuggestion[] {
  const clock = get(args, 'clock')
  const timezone = get(clock, 'timezone')
  const currentDueTimeMs = get(args, 'currentDueTimeMs')
  const currentRecurrenceRrule = get(args, 'currentRecurrenceRrule')
  const parsed = parseDueScheduleQuery({ query: get(args, 'query'), clock })
  const nlp: DueScheduleSuggestion[] = parsed
    ? [
        {
          id: 'nlp',
          title: parsed.label,
          subtitle: parsed.dueTimeMs == null ? 'Clear date' : 'Natural language',
          dueTimeMs: parsed.dueTimeMs,
          recurrenceRrule: parsed.recurrenceRrule,
          kind: 'nlp',
        },
      ]
    : []
  const presetRows: DueScheduleSuggestion[] = map(planDueSchedulePresets(clock), (preset) => ({
    id: preset.key,
    title: preset.label,
    subtitle: preset.hint || 'Remove start',
    dueTimeMs: preset.dueTimeMs == null ? null : withKeptTime(preset.dueTimeMs, currentDueTimeMs, timezone),
    recurrenceRrule: preset.dueTimeMs == null ? null : currentRecurrenceRrule,
    kind: 'preset',
  }))
  return concat(nlp, presetRows)
}

export function planDueScheduleRecurrenceChoices(args: {
  dueTimeMs: number | null
  clock: DueScheduleClock
}): DueScheduleRecurrenceChoice[] {
  const clock = get(args, 'clock')
  const timezone = get(clock, 'timezone')
  const dueTimeMs = get(args, 'dueTimeMs')
  const dayMs = startOfLocalDay(dueTimeMs ?? get(clock, 'nowMs'), timezone)
  const day = localDay(dayMs, timezone)
  const byday = BYDAY[day.weekday - 1]
  return compact([
    { id: 'none', label: 'No recurrence', recurrenceRrule: null },
    { id: 'daily', label: 'Every day', recurrenceRrule: 'FREQ=DAILY' },
    byday
      ? {
          id: 'weekly',
          label: `Every week on ${day.toFormat('ccc')}`,
          recurrenceRrule: `FREQ=WEEKLY;BYDAY=${byday}`,
        }
      : null,
    { id: 'weekdays', label: 'Every weekday', recurrenceRrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' },
    {
      id: 'monthly',
      label: `Every month on the ${day.toFormat('d')}`,
      recurrenceRrule: `FREQ=MONTHLY;BYMONTHDAY=${day.day}`,
    },
    {
      id: 'yearly',
      label: `Every year on ${day.toFormat('d LLL')}`,
      recurrenceRrule: `FREQ=YEARLY;BYMONTH=${day.month};BYMONTHDAY=${day.day}`,
    },
  ])
}

export function planDueScheduleMonth(args: { anchorMs: number; clock: DueScheduleClock }): DueScheduleMonth {
  const clock = get(args, 'clock')
  const timezone = get(clock, 'timezone')
  const todayStartMs = startOfLocalDay(get(clock, 'nowMs'), timezone)
  const monthStart = DateTime.fromMillis(get(args, 'anchorMs'), { zone: timezone }).startOf('month')
  const gridStart = monthStart.minus({ days: monthStart.weekday - 1 })
  const cells = map(range(42), (i) => {
    const day = gridStart.plus({ days: i })
    const dayStartMs = day.toMillis()
    return {
      dayStartMs,
      day: day.day,
      inMonth: day.month === monthStart.month,
      isToday: dayStartMs === todayStartMs,
    }
  })
  return {
    heading: monthStart.toFormat('LLL yyyy'),
    weekdays: DUE_SCHEDULE_WEEKDAYS,
    cells,
    previousMonthAnchorMs: monthStart.minus({ months: 1 }).toMillis(),
    nextMonthAnchorMs: monthStart.plus({ months: 1 }).toMillis(),
  }
}

export function dueScheduleFormFromApply(args: {
  dueTimeMs: number | null
  recurrenceRrule: string | null
  clock: DueScheduleClock
}): DueScheduleFormValues {
  const clock = get(args, 'clock')
  const timezone = get(clock, 'timezone')
  const dueTimeMs = get(args, 'dueTimeMs')
  const recurrenceRrule = get(args, 'recurrenceRrule')
  if (dueTimeMs == null) {
    const midnight = startOfLocalDay(get(clock, 'nowMs'), timezone)
    const midnightDate = new Date(midnight)
    return {
      hasDueDate: false,
      dueDate: midnightDate,
      dueTime: new Date(2000, 0, 1, 0, 0, 0, 0),
      recurrenceRrule: null,
    }
  }
  const wall = DateTime.fromMillis(dueTimeMs, { zone: timezone })
  return {
    hasDueDate: true,
    dueDate: new Date(dueTimeMs),
    dueTime: new Date(2000, 0, 1, wall.hour, wall.minute, 0, 0),
    recurrenceRrule,
  }
}

export function dueScheduleApplySuggestion(
  suggestion: DueScheduleSuggestion,
  clock: DueScheduleClock,
): DueScheduleFormValues {
  return dueScheduleFormFromApply({
    dueTimeMs: get(suggestion, 'dueTimeMs'),
    recurrenceRrule: get(suggestion, 'recurrenceRrule'),
    clock,
  })
}

export function dueScheduleEnterCommit(args: {
  query: string
  clock: DueScheduleClock
  currentRecurrenceRrule: string | null
}): DueScheduleFormValues | null {
  const parsed = parseDueScheduleQuery({ query: get(args, 'query'), clock: get(args, 'clock') })
  if (!parsed) return null
  return dueScheduleFormFromApply({
    dueTimeMs: parsed.dueTimeMs,
    recurrenceRrule: parsed.recurrenceRrule,
    clock: get(args, 'clock'),
  })
}

export function dueScheduleApplyRecurrenceChoice(args: {
  choice: DueScheduleRecurrenceChoice
  query: string
  currentDueTimeMs: number | null
  clock: DueScheduleClock
}): DueScheduleFormValues {
  const clock = get(args, 'clock')
  const todayStartMs = startOfLocalDay(get(clock, 'nowMs'), get(clock, 'timezone'))
  const parsed = parseDueScheduleQuery({ query: get(args, 'query'), clock })
  const dueTimeMs =
    parsed != null && parsed.dueTimeMs != null ? parsed.dueTimeMs : (get(args, 'currentDueTimeMs') ?? todayStartMs)
  return dueScheduleFormFromApply({
    dueTimeMs,
    recurrenceRrule: get(args, 'choice.recurrenceRrule'),
    clock,
  })
}

export function dueScheduleApplyCalendarDay(args: {
  dayStartMs: number
  query: string
  currentDueTimeMs: number | null
  currentRecurrenceRrule: string | null
  clock: DueScheduleClock
}): DueScheduleFormValues {
  const clock = get(args, 'clock')
  const timezone = get(clock, 'timezone')
  const dayStartMs = get(args, 'dayStartMs')
  const parsed = parseDueScheduleQuery({ query: get(args, 'query'), clock })
  const parsedTime = parsed != null && parsed.dueTimeMs != null ? overlayTimeFromDue(parsed.dueTimeMs, timezone) : null
  const dueTimeMs = parsedTime
    ? applyWallClock(dayStartMs, parsedTime, timezone)
    : withKeptTime(dayStartMs, get(args, 'currentDueTimeMs'), timezone)
  return dueScheduleFormFromApply({
    dueTimeMs,
    recurrenceRrule: parsed?.recurrenceRrule ?? get(args, 'currentRecurrenceRrule'),
    clock,
  })
}

export type DueScheduleApplyEvent =
  | { type: 'enter' }
  | { type: 'suggestion'; suggestion: DueScheduleSuggestion }
  | { type: 'recurrence'; choice: DueScheduleRecurrenceChoice }
  | { type: 'calendar'; dayStartMs: number }
  | { type: 'clear' }
  | { type: 'ms'; dueTimeMs: number | null; recurrenceRrule: string | null }

export function applyDueSchedule(
  state: {
    query: string
    clock: DueScheduleClock
    currentDueTimeMs: number | null
    currentRecurrenceRrule: string | null
  },
  event: DueScheduleApplyEvent,
): DueScheduleFormValues | null {
  const query = get(state, 'query')
  const clock = get(state, 'clock')
  const currentDueTimeMs = get(state, 'currentDueTimeMs')
  const currentRecurrenceRrule = get(state, 'currentRecurrenceRrule')
  switch (event.type) {
    case 'enter':
      return dueScheduleEnterCommit({ query, clock, currentRecurrenceRrule })
    case 'suggestion':
      return dueScheduleApplySuggestion(get(event, 'suggestion'), clock)
    case 'recurrence':
      return dueScheduleApplyRecurrenceChoice({
        choice: get(event, 'choice'),
        query,
        currentDueTimeMs,
        clock,
      })
    case 'calendar':
      return dueScheduleApplyCalendarDay({
        dayStartMs: get(event, 'dayStartMs'),
        query,
        currentDueTimeMs,
        currentRecurrenceRrule,
        clock,
      })
    case 'clear':
      return dueScheduleFormFromApply({ dueTimeMs: null, recurrenceRrule: null, clock })
    case 'ms':
      return dueScheduleFormFromApply({
        dueTimeMs: get(event, 'dueTimeMs'),
        recurrenceRrule: get(event, 'recurrenceRrule'),
        clock,
      })
  }
}

export type ComposerDuePatchApply = {
  save: 'due'
  due: DueScheduleFormValues
}

export function applyComposerDuePatch(
  state: {
    clock: DueScheduleClock
    currentDueTimeMs: number | null
    currentRecurrenceRrule: string | null
  },
  patch: { dueTimeMs: number | null; recurrenceRrule: string | null },
): ComposerDuePatchApply {
  const applied = applyDueSchedule(
    {
      query: '',
      clock: get(state, 'clock'),
      currentDueTimeMs: get(state, 'currentDueTimeMs'),
      currentRecurrenceRrule: get(state, 'currentRecurrenceRrule'),
    },
    { type: 'ms', dueTimeMs: get(patch, 'dueTimeMs'), recurrenceRrule: get(patch, 'recurrenceRrule') },
  )
  return {
    save: 'due',
    due: applied ?? dueScheduleFormFromApply({ dueTimeMs: null, recurrenceRrule: null, clock: get(state, 'clock') }),
  }
}

export type ComposerDueChip = {
  dueTimeMs: number | null
  recurrenceRrule: string | null
  label: string
}

export function composerDueChip(args: {
  hasDueDate: boolean
  dueDate: Date
  dueTime: Date
  recurrenceRrule: string | null
  clock: DueScheduleClock
}): ComposerDueChip {
  const clock = get(args, 'clock')
  const dueTimeMs = toDueTimeMs({
    hasDueDate: get(args, 'hasDueDate'),
    dueDate: get(args, 'dueDate'),
    dueTime: get(args, 'dueTime'),
    timezone: get(clock, 'timezone'),
  })
  const recurrenceRrule = trim(get(args, 'recurrenceRrule') ?? '') || null
  return {
    dueTimeMs,
    recurrenceRrule,
    label: formatDueScheduleCurrent({ dueTimeMs, recurrenceRrule, clock }),
  }
}
