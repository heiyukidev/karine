import { filter, find, includes, isEmpty, join, map, padStart, range, sortBy, some, without } from 'lodash'
import { DateTime } from 'luxon'
import { isDayLevelDue } from './dueScheduling'
import type { HabitPhase } from './habit'
import type { ReminderCadence, ReminderDays, TaskReminderScheduleInput } from './reminder'

export type ReminderTime = { hour: number; minute: number }

export type SavedReminder = { _id: string; hour: number; minute: number; days: ReminderDays }

export type ReminderRowState = {
  key: string
  reminderId: string | null
  time: ReminderTime | null
  everyDay: boolean
  weekdays: number[]
}

export type ReminderWeekdayChip = { weekday: number; label: string; selected: boolean }

export type ReminderRow = ReminderRowState & {
  timeValue: string
  chips: ReminderWeekdayChip[]
  canFire: boolean
  /** True when a row that cannot fire needs fixing, not just finishing: a fresh draft without a time only needs one. */
  warning: boolean
  label: string
}

export type ReminderEdit =
  | { kind: 'time'; value: string }
  | { kind: 'everyDay'; on: boolean }
  | { kind: 'weekday'; weekday: number }

export type ReminderWrite =
  | { kind: 'create'; cadence: ReminderCadence }
  | { kind: 'update'; reminderId: string; cadence: ReminderCadence }
  | { kind: 'hold' }

export type ReminderNotify = { kind: 'add'; cadence: ReminderCadence } | { kind: 'noop' } | { kind: 'blank' }

export type ReminderSectionInput = {
  saved: readonly SavedReminder[]
  local: readonly ReminderRowState[]
  isComplete: boolean
  dueTimeMs: number | null
  timezone: string
  bannerDismissed: boolean
}

export type ReminderSectionPlan = {
  statusSentence: string | null
  rows: ReminderRow[]
  notify: ReminderNotify
  showCutoverBanner: boolean
}

export const REMINDER_CUTOVER_BANNER_COPY = 'A start no longer pings. Add a Reminder to get a nudge.'

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

const ALL_WEEKDAYS = range(1, 8)

const pad = (value: number): string => padStart(String(value), 2, '0')

const formatTime = (time: ReminderTime): string => `${pad(time.hour)}:${pad(time.minute)}`

const parseTime = (value: string): ReminderTime | null => {
  const match = /^(\d{2}):(\d{2})/.exec(value)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return { hour, minute }
}

const savedToRowState = (saved: SavedReminder): ReminderRowState => ({
  key: saved._id,
  reminderId: saved._id,
  time: { hour: saved.hour, minute: saved.minute },
  everyDay: saved.days.kind === 'every_day',
  weekdays: saved.days.kind === 'weekdays' ? sortBy(saved.days.days) : [],
})

const rowCadence = (row: ReminderRowState): ReminderCadence | null => {
  if (!row.time) return null
  if (row.everyDay) return { ...row.time, days: { kind: 'every_day' } }
  if (isEmpty(row.weekdays)) return null
  return { ...row.time, days: { kind: 'weekdays', days: row.weekdays } }
}

const rowLabel = (row: ReminderRowState, cadence: ReminderCadence | null): string => {
  if (cadence && row.time) {
    const days = row.everyDay
      ? 'Every day'
      : join(
          map(row.weekdays, (weekday) => WEEKDAY_LABELS[weekday - 1]),
          ', ',
        )
    return `${days} at ${formatTime(row.time)}`
  }
  if (!row.time) return 'Pick a time.'
  return 'Cannot fire. Pick a day.'
}

const toRow = (row: ReminderRowState): ReminderRow => {
  const cadence = rowCadence(row)
  return {
    ...row,
    timeValue: row.time ? formatTime(row.time) : '',
    chips: map(ALL_WEEKDAYS, (weekday) => ({
      weekday,
      label: WEEKDAY_LABELS[weekday - 1],
      selected: row.everyDay || includes(row.weekdays, weekday),
    })),
    canFire: cadence !== null,
    warning: cadence === null && row.time !== null,
    label: rowLabel(row, cadence),
  }
}

export const newReminderDraft = (key: string): ReminderRowState => ({
  key,
  reminderId: null,
  time: null,
  everyDay: true,
  weekdays: [],
})

const applyEdit = (row: ReminderRowState, edit: ReminderEdit): ReminderRowState => {
  switch (edit.kind) {
    case 'time': {
      const time = parseTime(edit.value)
      return time ? { ...row, time } : row
    }
    case 'everyDay':
      return edit.on ? { ...row, everyDay: true } : { ...row, everyDay: false, weekdays: ALL_WEEKDAYS }
    case 'weekday': {
      if (row.everyDay) return { ...row, everyDay: false, weekdays: without(ALL_WEEKDAYS, edit.weekday) }
      const weekdays = includes(row.weekdays, edit.weekday)
        ? without(row.weekdays, edit.weekday)
        : sortBy([...row.weekdays, edit.weekday])
      return { ...row, weekdays }
    }
  }
}

export const planReminderWrite = (row: ReminderRowState): ReminderWrite => {
  const cadence = rowCadence(row)
  if (!cadence) return { kind: 'hold' }
  if (row.reminderId === null) return { kind: 'create', cadence }
  return { kind: 'update', reminderId: row.reminderId, cadence }
}

export const editReminderRow = (
  row: ReminderRowState,
  edit: ReminderEdit,
): { row: ReminderRowState; write: ReminderWrite } => {
  const next = applyEdit(row, edit)
  return { row: next, write: planReminderWrite(next) }
}

export const reminderDraftFromCadence = (key: string, cadence: ReminderCadence): ReminderRowState => ({
  key,
  reminderId: null,
  time: { hour: cadence.hour, minute: cadence.minute },
  everyDay: cadence.days.kind === 'every_day',
  weekdays: cadence.days.kind === 'weekdays' ? cadence.days.days : [],
})

const mergeRows = (saved: readonly SavedReminder[], local: readonly ReminderRowState[]): ReminderRowState[] => [
  ...map(saved, (reminder) => find(local, { reminderId: reminder._id }) ?? savedToRowState(reminder)),
  ...filter(local, { reminderId: null }),
]

const timeSpecificDue = (dueTimeMs: number | null, timezone: string): ReminderTime | null => {
  if (dueTimeMs === null || isDayLevelDue(dueTimeMs, timezone)) return null
  const due = DateTime.fromMillis(dueTimeMs, { zone: timezone })
  return { hour: due.hour, minute: due.minute }
}

const planNotify = (rows: readonly ReminderRowState[], dueTime: ReminderTime | null): ReminderNotify => {
  if (!dueTime) return some(rows, { time: null }) ? { kind: 'noop' } : { kind: 'blank' }
  const alreadyThere = some(
    rows,
    (row) => row.everyDay && row.time?.hour === dueTime.hour && row.time.minute === dueTime.minute,
  )
  return alreadyThere ? { kind: 'noop' } : { kind: 'add', cadence: { ...dueTime, days: { kind: 'every_day' } } }
}

const statusSentence = (rows: readonly ReminderRowState[], isComplete: boolean): string | null => {
  if (isEmpty(rows)) return null
  return isComplete ? 'Quiet while this task is complete.' : 'Fires until this task is complete.'
}

export const planReminderSection = (input: ReminderSectionInput): ReminderSectionPlan => {
  const rows = mergeRows(input.saved, input.local)
  const dueTime = timeSpecificDue(input.dueTimeMs, input.timezone)
  return {
    statusSentence: statusSentence(rows, input.isComplete),
    rows: map(rows, toRow),
    notify: planNotify(rows, dueTime),
    showCutoverBanner: dueTime !== null && isEmpty(input.saved) && !input.bannerDismissed,
  }
}

export type HabitReminderSectionInput = {
  saved: readonly SavedReminder[]
  local: readonly ReminderRowState[]
  phase: HabitPhase
  count: number
  target: number
  period: string
}

export type HabitReminderSectionPlan = {
  statusSentence: string | null
  rows: ReminderRow[]
}

const habitStatusSentence = ({ phase, count, target, period }: HabitReminderSectionInput): string => {
  if (phase === 'ended') return 'Quiet while this habit is ended. Resume keeps these reminders.'
  if (phase === 'archived') return 'Quiet while this habit is archived. Restore keeps these reminders.'
  if (count >= target) {
    return `Quiet for the rest of ${period}. ${count}/${target} met. Fires again if a check is undone.`
  }
  return `Fires until ${target} ${period}. ${count}/${target} so far.`
}

export const planHabitReminderSection = (input: HabitReminderSectionInput): HabitReminderSectionPlan => {
  const rows = mergeRows(input.saved, input.local)
  return {
    statusSentence: isEmpty(rows) ? null : habitStatusSentence(input),
    rows: map(rows, toRow),
  }
}

/** A Task Reminder: one ring at a date and time, and with Until done the same clock again on its days. */
export type SavedTaskReminder = SavedReminder & { at: number; untilDone: boolean }

export type TaskReminderRowState = ReminderRowState & {
  /** `YYYY-MM-DD` in the user timezone. */
  date: string | null
  untilDone: boolean
}

export type TaskReminderRow = TaskReminderRowState & {
  dateValue: string
  timeValue: string
  chips: ReminderWeekdayChip[]
  /** A one-shot past its time: it shows struck through and never rings again. */
  rung: boolean
  /** An Until done Reminder on a Complete Task: it rings again after Uncomplete. */
  muted: boolean
  /** Why the row cannot be saved yet, or null. */
  hint: string | null
}

export type TaskReminderEdit = ReminderEdit | { kind: 'date'; value: string } | { kind: 'untilDone'; on: boolean }

export type TaskReminderSchedule = Omit<TaskReminderScheduleInput, 'timezone'>

export type TaskReminderWrite =
  | { kind: 'create'; schedule: TaskReminderSchedule }
  | { kind: 'update'; reminderId: string; schedule: TaskReminderSchedule }
  | { kind: 'hold' }

export type TaskReminderNotify = { kind: 'add'; at: number } | { kind: 'noop' } | { kind: 'blank' }

export type TaskReminderSectionInput = {
  saved: readonly SavedTaskReminder[]
  local: readonly TaskReminderRowState[]
  isComplete: boolean
  dueTimeMs: number | null
  timezone: string
  nowMs: number
  bannerDismissed: boolean
}

export type TaskReminderSectionPlan = {
  statusSentence: string | null
  rows: TaskReminderRow[]
  notify: TaskReminderNotify
  showCutoverBanner: boolean
}

const parseDate = (value: string): string | null => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null)

const isoDateIn = (ms: number, timezone: string): string =>
  DateTime.fromMillis(ms, { zone: timezone }).toISODate() ?? ''

const taskRowAt = (row: TaskReminderRowState, timezone: string): number | null => {
  if (!row.date || !row.time) return null
  const [year, month, day] = map(row.date.split('-'), Number)
  return DateTime.fromObject({ year, month, day, ...row.time }, { zone: timezone }).toMillis()
}

const taskRowSchedule = (row: TaskReminderRowState, timezone: string): TaskReminderSchedule | null => {
  const at = taskRowAt(row, timezone)
  if (at === null) return null
  if (!row.untilDone) return { at, untilDone: false, days: { kind: 'every_day' } }
  const cadence = rowCadence(row)
  return cadence ? { at, untilDone: true, days: cadence.days } : null
}

const savedToTaskRowState = (saved: SavedTaskReminder, timezone: string): TaskReminderRowState => {
  const at = DateTime.fromMillis(saved.at, { zone: timezone })
  return {
    ...savedToRowState(saved),
    time: { hour: at.hour, minute: at.minute },
    date: at.toISODate(),
    untilDone: saved.untilDone,
  }
}

const taskRowHint = (row: TaskReminderRowState): string | null => {
  if (!row.date) return 'Pick a date.'
  if (!row.time) return 'Pick a time.'
  if (row.untilDone && !row.everyDay && isEmpty(row.weekdays)) return 'Pick a day to repeat on.'
  return null
}

const toTaskRow = (row: TaskReminderRowState, input: TaskReminderSectionInput): TaskReminderRow => {
  const at = taskRowAt(row, input.timezone)
  return {
    ...row,
    dateValue: row.date ?? '',
    timeValue: row.time ? formatTime(row.time) : '',
    chips: map(ALL_WEEKDAYS, (weekday) => ({
      weekday,
      label: WEEKDAY_LABELS[weekday - 1],
      selected: row.everyDay || includes(row.weekdays, weekday),
    })),
    rung: !row.untilDone && at !== null && at <= input.nowMs,
    muted: row.untilDone && input.isComplete,
    hint: taskRowHint(row),
  }
}

export const newTaskReminderDraft = (key: string, nowMs: number, timezone: string): TaskReminderRowState => ({
  ...newReminderDraft(key),
  date: isoDateIn(nowMs, timezone),
  untilDone: false,
})

export const taskReminderDraftAt = (key: string, at: number, timezone: string): TaskReminderRowState => {
  const wall = DateTime.fromMillis(at, { zone: timezone })
  return {
    ...newReminderDraft(key),
    time: { hour: wall.hour, minute: wall.minute },
    date: wall.toISODate(),
    untilDone: false,
  }
}

const applyTaskEdit = (row: TaskReminderRowState, edit: TaskReminderEdit): TaskReminderRowState => {
  switch (edit.kind) {
    case 'date': {
      const date = parseDate(edit.value)
      return date ? { ...row, date } : row
    }
    // Until done starts from every day, so switching it on rings without a second step.
    case 'untilDone':
      return edit.on ? { ...row, untilDone: true, everyDay: true, weekdays: [] } : { ...row, untilDone: false }
    default:
      return { ...row, ...applyEdit(row, edit) }
  }
}

export const planTaskReminderWrite = (row: TaskReminderRowState, timezone: string): TaskReminderWrite => {
  const schedule = taskRowSchedule(row, timezone)
  if (!schedule) return { kind: 'hold' }
  if (row.reminderId === null) return { kind: 'create', schedule }
  return { kind: 'update', reminderId: row.reminderId, schedule }
}

export const editTaskReminderRow = (row: TaskReminderRowState, edit: TaskReminderEdit): TaskReminderRowState =>
  applyTaskEdit(row, edit)

const planTaskNotify = (rows: readonly TaskReminderRowState[], input: TaskReminderSectionInput): TaskReminderNotify => {
  const due = input.dueTimeMs
  const futureTimedStart = due !== null && !isDayLevelDue(due, input.timezone) && due > input.nowMs
  if (!futureTimedStart) return some(rows, { time: null }) ? { kind: 'noop' } : { kind: 'blank' }
  const alreadyThere = some(rows, (row) => !row.untilDone && taskRowAt(row, input.timezone) === due)
  return alreadyThere ? { kind: 'noop' } : { kind: 'add', at: due }
}

export const planTaskReminderSection = (input: TaskReminderSectionInput): TaskReminderSectionPlan => {
  const saved = map(input.saved, (reminder) => savedToTaskRowState(reminder, input.timezone))
  const rows = [
    ...map(saved, (row) => find(input.local, { reminderId: row.reminderId }) ?? row),
    ...filter(input.local, { reminderId: null }),
  ]
  const dueTime = timeSpecificDue(input.dueTimeMs, input.timezone)
  return {
    statusSentence:
      input.isComplete && some(rows, 'untilDone')
        ? 'Until done Reminders are paused while this task is complete.'
        : null,
    rows: map(rows, (row) => toTaskRow(row, input)),
    notify: planTaskNotify(rows, input),
    showCutoverBanner: dueTime !== null && isEmpty(input.saved) && !input.bannerDismissed,
  }
}
