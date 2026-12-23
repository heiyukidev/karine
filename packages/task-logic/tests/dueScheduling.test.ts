import { map } from 'lodash'
import { describe, expect, it } from 'vitest'
import { Priority, TaskStatus, type Task } from '@karine/types'
import {
  computeDateContext,
  DUE_BEFORE_TOMORROW,
  formatDuePropertyRow,
  formatTaskDueSummary,
  formatTaskListDue,
  isDayLevelDue,
  isOverdue,
  processTaskPipeline,
  toDayLevelDueMs,
  TODAY_BUCKETS,
  toDueTimeMs,
} from '../pipeline'

const UTC_NOON_MS = 1749988800000
const UTC_TODAY_START_MS = 1749945600000
const UTC_ONE_AM_MS = 1749949200000
const UTC_TOMORROW_START_MS = 1750032000000
const UTC_DAY_AFTER_START_MS = 1750118400000
const UTC_NEXT7_END_MS = 1750636800000
const UTC_YESTERDAY_START_MS = 1749859200000
const UTC_PAST_TODAY_MS = UTC_NOON_MS - 60 * 60 * 1000
const UTC_FUTURE_TODAY_MS = UTC_NOON_MS + 60 * 60 * 1000
const NY_TODAY_START_MS = 1749960000000
const NY_TOMORROW_START_MS = 1750046400000
const NY_DAY_AFTER_START_MS = 1750132800000
const NY_NEXT7_END_MS = 1750651200000
const UTC_TOMORROW_THIRTEEN_MS = UTC_TOMORROW_START_MS + 13 * 60 * 60 * 1000

const CLOCK = { nowMs: UTC_NOON_MS, timezone: 'UTC' }

describe('isDayLevelDue', () => {
  it('is true only for local midnight in the given timezone', () => {
    expect(isDayLevelDue(UTC_TODAY_START_MS, 'UTC')).toBe(true)
    expect(isDayLevelDue(UTC_NOON_MS, 'UTC')).toBe(false)
    expect(isDayLevelDue(UTC_ONE_AM_MS, 'UTC')).toBe(false)
    expect(isDayLevelDue(NY_TODAY_START_MS, 'America/New_York')).toBe(true)
    expect(isDayLevelDue(UTC_TODAY_START_MS, 'America/New_York')).toBe(false)
  })
})

describe('toDayLevelDueMs', () => {
  it('returns local midnight for a fixed noon instant', () => {
    expect(toDayLevelDueMs(UTC_NOON_MS, 'UTC')).toBe(UTC_TODAY_START_MS)
    expect(toDayLevelDueMs(UTC_NOON_MS, 'America/New_York')).toBe(NY_TODAY_START_MS)
  })
})

describe('computeDateContext', () => {
  it('returns UTC midnight bounds for a fixed noon instant', () => {
    const ctx = computeDateContext(CLOCK)

    expect(ctx.nowMs).toBe(UTC_NOON_MS)
    expect(ctx.timezone).toBe('UTC')
    expect(ctx.todayStartMs).toBe(UTC_TODAY_START_MS)
    expect(ctx.tomorrowStartMs).toBe(UTC_TOMORROW_START_MS)
    expect(ctx.dayAfterTomorrowStartMs).toBe(UTC_DAY_AFTER_START_MS)
    expect(ctx.next7DaysEndMs).toBe(UTC_NEXT7_END_MS)
  })

  it('shifts start-of-day when timezone is America/New_York', () => {
    const utc = computeDateContext(CLOCK)
    const newYork = computeDateContext({ nowMs: UTC_NOON_MS, timezone: 'America/New_York' })

    expect(newYork.todayStartMs).toBe(NY_TODAY_START_MS)
    expect(newYork.tomorrowStartMs).toBe(NY_TOMORROW_START_MS)
    expect(newYork.dayAfterTomorrowStartMs).toBe(NY_DAY_AFTER_START_MS)
    expect(newYork.next7DaysEndMs).toBe(NY_NEXT7_END_MS)
    expect(newYork.todayStartMs).not.toBe(utc.todayStartMs)
  })
})

describe('isOverdue', () => {
  it('treats yesterday date-only as chrome-overdue and today date-only as not', () => {
    const ctx = computeDateContext(CLOCK)

    expect(isOverdue({ dueTime: UTC_YESTERDAY_START_MS }, ctx)).toBe(true)
    expect(isOverdue({ dueTime: UTC_TODAY_START_MS }, ctx)).toBe(false)
  })

  it('treats a past time today as chrome-overdue and a future time today as not', () => {
    const ctx = computeDateContext(CLOCK)

    expect(isOverdue({ dueTime: UTC_PAST_TODAY_MS }, ctx)).toBe(true)
    expect(isOverdue({ dueTime: UTC_FUTURE_TODAY_MS }, ctx)).toBe(false)
  })

  it('never treats a completed Task as chrome-overdue', () => {
    const ctx = computeDateContext(CLOCK)

    expect(isOverdue({ dueTime: UTC_YESTERDAY_START_MS, status: TaskStatus.completed }, ctx)).toBe(false)
    expect(isOverdue({ dueTime: UTC_PAST_TODAY_MS, status: TaskStatus.completed }, ctx)).toBe(false)
  })

  it('treats New York local midnight today as not overdue while UTC midnight is time-specific past', () => {
    const ctx = computeDateContext({ nowMs: UTC_NOON_MS, timezone: 'America/New_York' })

    expect(isOverdue({ dueTime: NY_TODAY_START_MS }, ctx)).toBe(false)
    expect(isOverdue({ dueTime: UTC_TODAY_START_MS }, ctx)).toBe(true)
  })
})

describe('formatTaskDueSummary', () => {
  it('summarizes day-level today as Today and time-specific today as HH:mm', () => {
    const ctx = computeDateContext(CLOCK)

    expect(formatTaskDueSummary({ dueTime: UTC_TODAY_START_MS }, ctx)).toBe('Today')
    expect(formatTaskDueSummary({ dueTime: UTC_FUTURE_TODAY_MS }, ctx)).toBe('13:00')
  })

  it('summarizes other days as dd/MM/yyyy when day-level and dd/MM/yyyy HH:mm when time-specific', () => {
    const ctx = computeDateContext(CLOCK)

    expect(formatTaskDueSummary({ dueTime: UTC_TOMORROW_START_MS }, ctx)).toBe('16/06/2025')
    expect(formatTaskDueSummary({ dueTime: UTC_TOMORROW_THIRTEEN_MS }, ctx)).toBe('16/06/2025 13:00')
  })

  it('renders the same millisecond as a different string in a different timezone', () => {
    const utc = computeDateContext(CLOCK)
    const newYork = computeDateContext({ nowMs: UTC_NOON_MS, timezone: 'America/New_York' })

    expect(map([utc, newYork], (ctx) => formatTaskDueSummary({ dueTime: UTC_FUTURE_TODAY_MS }, ctx))).toEqual([
      '13:00',
      '09:00',
    ])
  })
})

describe('formatTaskListDue', () => {
  it('uses Today, Tomorrow, and an English day for the list row', () => {
    const ctx = computeDateContext(CLOCK)

    expect(formatTaskListDue({ dueTime: UTC_TODAY_START_MS }, ctx)).toBe('Today')
    expect(formatTaskListDue({ dueTime: UTC_FUTURE_TODAY_MS }, ctx)).toBe('13:00')
    expect(formatTaskListDue({ dueTime: UTC_TOMORROW_START_MS }, ctx)).toBe('Tomorrow')
    expect(formatTaskListDue({ dueTime: UTC_TOMORROW_THIRTEEN_MS }, ctx)).toBe('Tomorrow 13:00')
    expect(formatTaskListDue({ dueTime: UTC_YESTERDAY_START_MS }, ctx)).toBe('14 Jun')
    expect(formatTaskListDue({ dueTime: Date.UTC(2022, 4, 7) }, ctx)).toBe('7 May 2022')
  })
})

describe('formatDuePropertyRow', () => {
  it('labels missing due as Due and today / tomorrow with optional compact time', () => {
    const ctx = computeDateContext(CLOCK)

    expect(formatDuePropertyRow(null, ctx)).toBe('Start')
    expect(formatDuePropertyRow(UTC_TODAY_START_MS, ctx)).toBe('Today')
    expect(formatDuePropertyRow(UTC_FUTURE_TODAY_MS, ctx)).toBe('Today 13:00')
    expect(formatDuePropertyRow(UTC_TOMORROW_START_MS, ctx)).toBe('Tomorrow')
    expect(formatDuePropertyRow(UTC_TOMORROW_THIRTEEN_MS, ctx)).toBe('Tomorrow 13:00')
  })
})

describe('toDueTimeMs', () => {
  it('returns null without a due and combines date + time in the given timezone', () => {
    const dueDate = new Date(UTC_TODAY_START_MS)
    const midnight = new Date(UTC_TODAY_START_MS)
    midnight.setHours(0, 0, 0, 0)
    const afternoon = new Date(UTC_TODAY_START_MS)
    afternoon.setHours(13, 0, 0, 0)

    expect(toDueTimeMs({ hasDueDate: false, dueDate, dueTime: afternoon, timezone: 'UTC' })).toBeNull()
    expect(toDueTimeMs({ hasDueDate: true, dueDate, dueTime: midnight, timezone: 'UTC' })).toBe(UTC_TODAY_START_MS)
    expect(toDueTimeMs({ hasDueDate: true, dueDate, dueTime: afternoon, timezone: 'UTC' })).toBe(UTC_FUTURE_TODAY_MS)
  })
})

describe('due buckets', () => {
  it('keeps timed-past-today in TODAY while chrome is overdue', () => {
    const ctx = computeDateContext(CLOCK)
    const task: Task = {
      id: 'timed_past_today',
      createdAt: UTC_NOON_MS,
      title: 'Task',
      status: TaskStatus.active,
      ownerId: 'owner_1',
      teamId: 'team_1',
      priority: Priority.Neutral,
      dueTime: UTC_PAST_TODAY_MS,
    }
    const { buckets } = processTaskPipeline([task], { buckets: TODAY_BUCKETS }, CLOCK)

    expect(isOverdue(task, ctx)).toBe(true)
    expect(DUE_BEFORE_TOMORROW(task, ctx)).toBe(true)
    expect(map(buckets, 'key')).toEqual(['today'])
  })
})
