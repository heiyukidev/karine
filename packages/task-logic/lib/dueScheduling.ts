import { get, isEqual, pick } from 'lodash'
import { DateTime } from 'luxon'
import { addLocalDays, atLocalTime, startOfLocalDay } from '@karine/datetime'
import { TaskStatus } from '@karine/types'

export type DateContext = {
  readonly nowMs: number
  readonly timezone: string
  readonly todayStartMs: number
  readonly tomorrowStartMs: number
  readonly dayAfterTomorrowStartMs: number
  readonly next7DaysEndMs: number
}

export interface TaskDateInfo {
  dueTime?: number | null
  endTime?: number
  status?: TaskStatus
}

export function computeDateContext(clock: { nowMs: number; timezone: string }): DateContext {
  const nowMs = get(clock, 'nowMs')
  const timezone = get(clock, 'timezone')
  return {
    nowMs,
    timezone,
    todayStartMs: startOfLocalDay(nowMs, timezone),
    tomorrowStartMs: addLocalDays(nowMs, 1, timezone),
    dayAfterTomorrowStartMs: addLocalDays(nowMs, 2, timezone),
    next7DaysEndMs: addLocalDays(nowMs, 8, timezone),
  }
}

export function formatDisplayTime(ms: number, timezone: string): string {
  return DateTime.fromMillis(ms, { zone: timezone }).toFormat('HH:mm')
}

function formatDisplayDate(ms: number, timezone: string): string {
  return DateTime.fromMillis(ms, { zone: timezone }).toFormat('dd/MM/yyyy')
}

function formatListDay(ms: number, timezone: string, withYear: boolean): string {
  const pattern = withYear ? 'd MMM yyyy' : 'd MMM'
  return DateTime.fromMillis(ms, { zone: timezone }).setLocale('en').toFormat(pattern)
}

function formatDisplayDateTime(ms: number, timezone: string): string {
  return DateTime.fromMillis(ms, { zone: timezone }).toFormat('dd/MM/yyyy HH:mm')
}

export function isDayLevelDue(dueTimeMs: number, timezone: string): boolean {
  return dueTimeMs === startOfLocalDay(dueTimeMs, timezone)
}

export function toDayLevelDueMs(ms: number, timezone: string): number {
  return startOfLocalDay(ms, timezone)
}

export const isOverdue = (task: TaskDateInfo, ctx: DateContext): boolean => {
  const dueTime = get(task, 'dueTime') as number | undefined | null
  if (dueTime == null) return false
  if (get(task, 'status') === TaskStatus.completed) return false
  if (isDayLevelDue(dueTime, ctx.timezone)) return dueTime < ctx.todayStartMs
  return dueTime < ctx.nowMs
}

export const toDueTimeMs = (args: {
  hasDueDate: boolean
  dueDate: Date
  dueTime: Date
  timezone: string
}): number | null => {
  if (get(args, 'hasDueDate') !== true) return null
  const timezone = get(args, 'timezone')
  const dayStartMs = startOfLocalDay(get(args, 'dueDate').getTime(), timezone)
  const wallClock = {
    hour: get(args, 'dueTime').getHours(),
    minute: get(args, 'dueTime').getMinutes(),
  }
  if (isEqual(pick(wallClock, ['hour', 'minute']), { hour: 0, minute: 0 })) {
    return dayStartMs
  }
  return atLocalTime(dayStartMs, timezone, wallClock)
}

export const formatDuePropertyRow = (dueTimeMs: number | null | undefined, ctx: DateContext): string => {
  if (dueTimeMs == null) return 'Start'

  const timezone = get(ctx, 'timezone')
  const dateOnly = isDayLevelDue(dueTimeMs, timezone)
  const isToday = dueTimeMs >= ctx.todayStartMs && dueTimeMs < ctx.tomorrowStartMs
  const isTomorrow = dueTimeMs >= ctx.tomorrowStartMs && dueTimeMs < ctx.dayAfterTomorrowStartMs
  const timeLabel = formatDisplayTime(dueTimeMs, timezone)

  if (isToday) return dateOnly ? 'Today' : `Today ${timeLabel}`
  if (isTomorrow) return dateOnly ? 'Tomorrow' : `Tomorrow ${timeLabel}`
  if (dateOnly) return formatDisplayDate(dueTimeMs, timezone)
  return formatDisplayDateTime(dueTimeMs, timezone)
}

export const formatTaskListDue = (task: TaskDateInfo, ctx: DateContext): string => {
  const dueTime = get(task, 'dueTime') as number | undefined | null
  if (dueTime == null) return ''

  const timezone = get(ctx, 'timezone')
  const dateOnly = isDayLevelDue(dueTime, timezone)
  const isToday = dueTime >= ctx.todayStartMs && dueTime < ctx.tomorrowStartMs
  const isTomorrow = dueTime >= ctx.tomorrowStartMs && dueTime < ctx.dayAfterTomorrowStartMs
  const timeLabel = formatDisplayTime(dueTime, timezone)

  if (isToday) {
    if (dateOnly) return 'Today'
    const endTime = get(task, 'endTime') as number | undefined
    if (endTime == null) return timeLabel
    return `${timeLabel} - ${formatDisplayTime(endTime, timezone)}`
  }

  if (isTomorrow) return dateOnly ? 'Tomorrow' : `Tomorrow ${timeLabel}`

  const dueYear = DateTime.fromMillis(dueTime, { zone: timezone }).year
  const nowYear = DateTime.fromMillis(ctx.nowMs, { zone: timezone }).year
  const dayLabel = formatListDay(dueTime, timezone, dueYear !== nowYear)
  return dateOnly ? dayLabel : `${dayLabel} ${timeLabel}`
}

export const formatSubtaskDueLabel = (task: TaskDateInfo, ctx: DateContext): string => {
  const dueTime = get(task, 'dueTime') as number | undefined | null
  if (dueTime == null) return ''

  const timezone = get(ctx, 'timezone')
  const yesterdayStartMs = addLocalDays(ctx.nowMs, -1, timezone)
  const isYesterday = dueTime >= yesterdayStartMs && dueTime < ctx.todayStartMs
  if (!isYesterday) return formatTaskListDue(task, ctx)
  if (isDayLevelDue(dueTime, timezone)) return 'Yesterday'
  return `Yesterday ${formatDisplayTime(dueTime, timezone)}`
}

export const formatTaskDueSummary = (task: TaskDateInfo, ctx: DateContext): string => {
  const dueTime = get(task, 'dueTime') as number | undefined | null
  if (dueTime == null) return ''

  const isToday = dueTime >= ctx.todayStartMs && dueTime < ctx.tomorrowStartMs
  const dateOnly = isDayLevelDue(dueTime, ctx.timezone)
  const timezone = get(ctx, 'timezone')

  if (isToday) {
    if (dateOnly) return 'Today'
    const endTime = get(task, 'endTime') as number | undefined
    if (endTime == null) return formatDisplayTime(dueTime, timezone)
    return `${formatDisplayTime(dueTime, timezone)} - ${formatDisplayTime(endTime, timezone)}`
  }

  if (dateOnly) return formatDisplayDate(dueTime, timezone)
  return formatDisplayDateTime(dueTime, timezone)
}

export type DueBucketPredicate = (task: TaskDateInfo, ctx: DateContext) => boolean

export const matchesOverdueBucket: DueBucketPredicate = (task, ctx) => {
  const dueTime = get(task, 'dueTime') as number | undefined | null
  return dueTime != null && dueTime < ctx.todayStartMs
}

export const matchesTodayBucket: DueBucketPredicate = (task, ctx) => {
  const dueTime = get(task, 'dueTime') as number | undefined | null
  return dueTime != null && dueTime >= ctx.todayStartMs && dueTime < ctx.tomorrowStartMs
}

export const matchesNext7DaysBucket: DueBucketPredicate = (task, ctx) => {
  const dueTime = get(task, 'dueTime') as number | undefined | null
  return dueTime != null && dueTime >= ctx.tomorrowStartMs && dueTime < ctx.next7DaysEndMs
}

export const matchesLaterBucket: DueBucketPredicate = (task, ctx) => {
  const dueTime = get(task, 'dueTime') as number | undefined | null
  return dueTime != null && dueTime >= ctx.next7DaysEndMs
}

export const matchesNoDueDateBucket: DueBucketPredicate = (task) => get(task, 'dueTime') == null

/** Tasks with a due timestamp strictly before local start of tomorrow (Today tab window). */
export const DUE_BEFORE_TOMORROW: DueBucketPredicate = (task, ctx) => {
  const dueTime = get(task, 'dueTime') as number | undefined | null
  return dueTime != null && dueTime < ctx.tomorrowStartMs
}
