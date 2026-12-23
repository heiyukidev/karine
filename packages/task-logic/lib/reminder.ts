import { filter, includes, isEmpty, isInteger, map, range, sortBy, uniq } from 'lodash'
import { DateTime, IANAZone } from 'luxon'
import { periodCount, type HabitSnapshot } from '../habit'

export type ReminderDays = { kind: 'every_day' } | { kind: 'weekdays'; days: number[] }

export type ReminderCadence = {
  hour: number
  minute: number
  days: ReminderDays
}

export type TaskFireState = {
  archived: boolean
  complete: boolean
}

/** `periodTimezone` is the Habit's own zone, so the period count matches its ledger; the Reminder zone only sets the clock. */
export type ReminderFireOwner =
  | { kind: 'habit'; habit: HabitSnapshot; periodTimezone: string }
  | { kind: 'task'; task: TaskFireState }

const dayMatches = (days: ReminderDays, weekday: number): boolean =>
  days.kind === 'every_day' || includes(days.days, weekday)

/**
 * The first instant showing this wall time on `day`. Luxon picks a repeated (fall-back) wall time's
 * offset from the current clock, so try the day's two offsets and keep the earliest that matches.
 * A skipped (spring-forward) wall time matches neither and keeps Luxon's shift forward.
 */
const firstInstantAt = (day: DateTime, hour: number, minute: number, timezone: string): number => {
  const wall = DateTime.fromObject({ year: day.year, month: day.month, day: day.day, hour, minute }, { zone: timezone })
  const wallAsUtcMs = Date.UTC(day.year, day.month - 1, day.day, hour, minute)
  const matching = filter(
    map(uniq([day.startOf('day').offset, day.endOf('day').offset]), (offset) => wallAsUtcMs - offset * 60_000),
    (ms) => {
      const local = DateTime.fromMillis(ms, { zone: timezone })
      return local.hour === hour && local.minute === minute
    },
  )
  return isEmpty(matching) ? wall.toMillis() : Math.min(...matching)
}

export const nextReminderFireAt = (cadence: ReminderCadence, afterMs: number, timezone: string): number => {
  const startDay = DateTime.fromMillis(afterMs, { zone: timezone }).startOf('day')
  for (const offset of range(0, 8)) {
    const day = startDay.plus({ days: offset })
    if (!dayMatches(cadence.days, day.weekday)) continue
    const fireAt = firstInstantAt(day, cadence.hour, cadence.minute, timezone)
    if (fireAt > afterMs) return fireAt
  }
  throw new Error('Reminder cadence has no weekday')
}

const cadenceMatches = (cadence: ReminderCadence, nowMs: number, timezone: string): boolean => {
  if (cadence.days.kind === 'weekdays' && isEmpty(cadence.days.days)) return false
  const minuteStart = DateTime.fromMillis(nowMs, { zone: timezone }).startOf('minute').toMillis()
  return nextReminderFireAt(cadence, minuteStart - 1, timezone) === minuteStart
}

export type ReminderScheduleInput = ReminderCadence & { timezone: string }

export const parseReminderSchedule = (input: ReminderScheduleInput): ReminderScheduleInput => {
  const { hour, minute, days, timezone } = input
  if (!isInteger(hour) || hour < 0 || hour > 23) throw new Error('Reminder hour must be 0-23')
  if (!isInteger(minute) || minute < 0 || minute > 59) throw new Error('Reminder minute must be 0-59')
  if (!IANAZone.isValidZone(timezone)) throw new Error('Reminder timezone is not a valid IANA zone')
  if (days.kind === 'every_day') return { hour, minute, days: { kind: 'every_day' }, timezone }
  if (isEmpty(days.days)) throw new Error('Reminder weekdays must not be empty')
  if (uniq(days.days).length !== days.days.length) throw new Error('Reminder weekdays must be unique')
  for (const weekday of days.days) {
    if (!isInteger(weekday) || weekday < 1 || weekday > 7) throw new Error('Reminder weekdays must be 1-7')
  }
  return { hour, minute, days: { kind: 'weekdays', days: sortBy(days.days) }, timezone }
}

const habitFires = (habit: HabitSnapshot, nowMs: number, timezone: string): boolean => {
  if (habit.phase !== 'active') return false
  return periodCount(habit, nowMs, timezone).count < habit.target
}

/** A Task Reminder rings at its exact time, whatever the weekday, so only the Task's state decides. */
export const taskReminderFires = (task: TaskFireState): boolean => task.archived === false && task.complete === false

export const reminderFires = (
  cadence: ReminderCadence,
  owner: ReminderFireOwner,
  nowMs: number,
  timezone: string,
): boolean => {
  if (!cadenceMatches(cadence, nowMs, timezone)) return false
  switch (owner.kind) {
    case 'habit':
      return habitFires(owner.habit, nowMs, owner.periodTimezone)
    case 'task':
      return taskReminderFires(owner.task)
  }
}

/** A Task Reminder rings once at `at`; with `untilDone` it then rings at the same clock on `days` until done. */
export type TaskReminderScheduleInput = { at: number; untilDone: boolean; days: ReminderDays; timezone: string }

export type TaskReminderSchedule = ReminderScheduleInput & { firstAt: number; untilDone: boolean }

export const parseTaskReminderSchedule = (input: TaskReminderScheduleInput): TaskReminderSchedule => {
  if (!Number.isFinite(input.at)) throw new Error('Reminder time must be a finite instant')
  if (!IANAZone.isValidZone(input.timezone)) throw new Error('Reminder timezone is not a valid IANA zone')
  const wall = DateTime.fromMillis(input.at, { zone: input.timezone })
  const days: ReminderDays = input.untilDone ? input.days : { kind: 'every_day' }
  const schedule = parseReminderSchedule({ hour: wall.hour, minute: wall.minute, days, timezone: input.timezone })
  return { ...schedule, firstAt: input.at, untilDone: input.untilDone }
}

/**
 * The next ring strictly after `afterMs`: the first ring when it is still ahead, then the Until done cadence.
 * `undefined` is a one-shot that has rung. A Task Reminder without `firstAt` predates one-shots and is Until done.
 */
export const nextTaskReminderFireAt = (
  reminder: ReminderCadence & { firstAt?: number; untilDone: boolean },
  afterMs: number,
  timezone: string,
): number | undefined => {
  if (reminder.firstAt !== undefined && reminder.firstAt > afterMs) return reminder.firstAt
  if (!reminder.untilDone) return undefined
  return nextReminderFireAt(reminder, afterMs, timezone)
}
