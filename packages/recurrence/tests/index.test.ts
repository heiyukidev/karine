import type { Task } from '@karine/types'
import { Priority, TaskStatus } from '@karine/types'
import { SLOT_OUTCOME, buildVirtualOccurrenceId } from '@karine/types/series'
import { get, map } from 'lodash'
import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import {
  getNextOccurrenceDueTime,
  slotTimelineForWindow,
  isOccurrenceSlotSuppressed,
  listVirtualOccurrenceTimesForWindow,
  migrateLegacyExceptionDatesToOccurrences,
  normalizeRecurrence,
  occurrencesInWindow,
  resolveTrailingNextSlotMs,
  toVirtual,
  TRAILING_NEXT_WINDOW_MS,
  validate,
  type RecurrencePersistence,
} from '../index'
import * as recurrenceExports from '../index'

const BASE_MS = Date.UTC(2025, 0, 1, 12, 0, 0)

const templateTask = (overrides: Partial<Task> = {}): Task => ({
  id: 'root-template',
  title: 'Series',
  status: TaskStatus.active,
  ownerId: 'owner-1',
  teamId: 'team-1',
  priority: Priority.Neutral,
  dueTime: BASE_MS,
  recurrence: {
    rrule: 'FREQ=DAILY',
    timezone: 'UTC',
    isActive: true,
    rootTaskId: 'root-template',
  },
  ...overrides,
})

describe('getNextOccurrenceDueTime', () => {
  it('skips a single hourly slot in exceptionOccurrences', () => {
    const anchor = Date.UTC(2026, 0, 10, 9, 0, 0)
    const slot13 = Date.UTC(2026, 0, 10, 13, 0, 0)
    const next = getNextOccurrenceDueTime({
      templateDueTime: anchor,
      recurrence: {
        rrule: 'FREQ=HOURLY;INTERVAL=1',
        timezone: 'UTC',
        isActive: true,
      },
      afterTime: Date.UTC(2026, 0, 10, 12, 0, 0),
      completedDueTimes: new Set(),
      exceptionOccurrences: [slot13],
    })
    expect(next).toBe(Date.UTC(2026, 0, 10, 14, 0, 0))
  })
})

describe('trailing-next slot window', () => {
  const lastScheduledMs = Date.UTC(2026, 0, 1, 9, 0, 0)
  const hourly = {
    rrule: 'FREQ=HOURLY;INTERVAL=1',
    timezone: 'UTC',
    isActive: true,
  }

  it('is eight days in milliseconds', () => {
    expect(TRAILING_NEXT_WINDOW_MS).toBe(8 * 86_400_000)
  })

  it('returns the next hourly slot after the last scheduled slot', () => {
    expect(
      resolveTrailingNextSlotMs({
        lastScheduledMs,
        recurrence: hourly,
        templateDueTime: lastScheduledMs,
      }),
    ).toBe(Date.UTC(2026, 0, 1, 10, 0, 0))
  })

  it('does not look up a trailing next Slot for daily Recurrence', () => {
    expect(
      resolveTrailingNextSlotMs({
        lastScheduledMs,
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone: 'UTC',
          isActive: true,
        },
        templateDueTime: lastScheduledMs,
      }),
    ).toBeUndefined()
  })
})

describe('listVirtualOccurrenceTimesForWindow', () => {
  it('caps daily recurrence at seven occurrences in a long window', () => {
    const windowStart = Date.UTC(2025, 0, 2, 0, 0, 0)
    const windowEnd = Date.UTC(2025, 2, 1, 0, 0, 0)
    const times = listVirtualOccurrenceTimesForWindow({
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        rootTaskId: 'r',
      },
      templateDueTime: BASE_MS,
      windowStart,
      windowEnd,
      nowMs: windowStart,
    })
    expect(times).toHaveLength(7)
    expect(times[0]).toBe(Date.UTC(2025, 0, 2, 12, 0, 0))
  })

  it('allows maxOccurrences override to exceed the default daily cap', () => {
    const windowStart = Date.UTC(2025, 0, 2, 0, 0, 0)
    const windowEnd = Date.UTC(2025, 2, 1, 0, 0, 0)
    const times = listVirtualOccurrenceTimesForWindow({
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        rootTaskId: 'r',
      },
      templateDueTime: BASE_MS,
      windowStart,
      windowEnd,
      nowMs: windowStart,
      maxOccurrences: 20,
    })
    expect(times).toHaveLength(20)
    expect(times[0]).toBe(Date.UTC(2025, 0, 2, 12, 0, 0))
    expect(times[19]).toBe(Date.UTC(2025, 0, 21, 12, 0, 0))
  })

  it('limits sub-daily recurrence to the list window and forty-eight hours from now', () => {
    const nowMs = Date.UTC(2025, 0, 1, 12, 0, 0)
    const windowStart = nowMs
    const windowEnd = Date.UTC(2025, 0, 10, 0, 0, 0)
    const anchor = Date.UTC(2025, 0, 1, 12, 0, 0)
    const times = listVirtualOccurrenceTimesForWindow({
      recurrence: {
        rrule: 'FREQ=HOURLY;INTERVAL=1',
        timezone: 'UTC',
        isActive: true,
        rootTaskId: 'r',
      },
      templateDueTime: anchor,
      windowStart,
      windowEnd,
      nowMs,
    })
    expect(times.length).toBe(47)
    expect(times[0]).toBe(Date.UTC(2025, 0, 1, 13, 0, 0))
    expect(times[46]).toBe(Date.UTC(2025, 0, 3, 11, 0, 0))
  })

  it('returns one next weekly occurrence in a long window', () => {
    const anchor = Date.UTC(2025, 0, 6, 10, 0, 0)
    const windowStart = Date.UTC(2025, 0, 5, 0, 0, 0)
    const windowEnd = Date.UTC(2025, 5, 1, 0, 0, 0)
    const times = listVirtualOccurrenceTimesForWindow({
      recurrence: {
        rrule: 'FREQ=WEEKLY;BYDAY=MO',
        timezone: 'UTC',
        isActive: true,
        rootTaskId: 'r',
      },
      templateDueTime: anchor,
      windowStart,
      windowEnd,
      nowMs: windowStart,
    })
    expect(times).toHaveLength(1)
    expect(times[0]).toBe(Date.UTC(2025, 0, 13, 10, 0, 0))
  })

  it('honors Exception Occurrences when expanding virtuals', () => {
    const tz = 'America/New_York'
    const occMorning = DateTime.fromObject(
      { year: 2025, month: 6, day: 11, hour: 9, minute: 0 },
      { zone: tz },
    ).toMillis()
    const windowStart = DateTime.fromObject({ year: 2025, month: 6, day: 9 }, { zone: tz }).startOf('day').toMillis()
    const windowEnd = DateTime.fromObject({ year: 2025, month: 6, day: 15 }, { zone: tz }).startOf('day').toMillis()
    const recurrence: RecurrencePersistence = {
      rrule: 'FREQ=DAILY',
      timezone: tz,
      isActive: true,
      rootTaskId: 'r',
      exceptionOccurrences: [occMorning],
    }
    const times = listVirtualOccurrenceTimesForWindow({
      recurrence,
      templateDueTime: DateTime.fromObject(
        { year: 2025, month: 6, day: 10, hour: 9, minute: 0 },
        { zone: tz },
      ).toMillis(),
      windowStart,
      windowEnd,
      nowMs: windowStart,
    })
    expect(times.includes(occMorning)).toBe(false)
  })

  it('maps listed times to toVirtual tasks', () => {
    const task = templateTask()
    const windowStart = Date.UTC(2025, 0, 2, 0, 0, 0)
    const windowEnd = Date.UTC(2025, 0, 5, 0, 0, 0)
    const times = listVirtualOccurrenceTimesForWindow({
      recurrence: task.recurrence!,
      templateDueTime: task.dueTime!,
      windowStart,
      windowEnd,
      nowMs: windowStart,
    })
    const virtuals = map(times, (occ) => toVirtual(task, occ))
    expect(virtuals).toHaveLength(3)
    expect(virtuals[0].originalOccurrenceDueTime).toBe(virtuals[0].dueTime)
    expect(virtuals[0].status).toBe('active')
    expect(get(virtuals, '0.id')).toBe(
      buildVirtualOccurrenceId({
        kind: 'virtual',
        seriesRootId: 'root-template',
        slot: get(virtuals, '0.dueTime'),
      }),
    )
  })
})

describe('occurrencesInWindow', () => {
  it('returns daily occurrences excluding template dueTime', () => {
    const winStart = Date.UTC(2025, 0, 2, 0, 0, 0)
    const winEnd = Date.UTC(2025, 0, 4, 0, 0, 0)
    const occ = occurrencesInWindow('FREQ=DAILY', BASE_MS, winStart, winEnd)
    expect(occ).toEqual([Date.UTC(2025, 0, 2, 12, 0, 0), Date.UTC(2025, 0, 3, 12, 0, 0)])
  })

  it('returns weekly occurrences', () => {
    const anchor = Date.UTC(2025, 0, 6, 10, 0, 0)
    const winStart = Date.UTC(2025, 0, 5, 0, 0, 0)
    const winEnd = Date.UTC(2025, 0, 27, 0, 0, 0)
    const occ = occurrencesInWindow('FREQ=WEEKLY;BYDAY=MO', anchor, winStart, winEnd)
    expect(occ).toEqual([Date.UTC(2025, 0, 13, 10, 0, 0), Date.UTC(2025, 0, 20, 10, 0, 0)])
  })

  it('respects endAt', () => {
    const winStart = Date.UTC(2025, 0, 1, 0, 0, 0)
    const winEnd = Date.UTC(2025, 0, 10, 0, 0, 0)
    const endAt = Date.UTC(2025, 0, 3, 23, 59, 59)
    const occ = occurrencesInWindow('FREQ=DAILY', BASE_MS, winStart, winEnd, endAt)
    expect(occ.every((t) => t <= endAt)).toBe(true)
    expect(occ).toContain(Date.UTC(2025, 0, 2, 12, 0, 0))
    expect(occ).toContain(Date.UTC(2025, 0, 3, 12, 0, 0))
  })

  it('returns empty array on bad RRULE', () => {
    expect(occurrencesInWindow('%%%BAD%%%', BASE_MS, 0, Date.UTC(2030, 0, 1))).toEqual([])
  })
})

describe('toVirtual', () => {
  it('uses rootTaskId and occurrence time in id', () => {
    const task = templateTask()
    const occTime = Date.UTC(2025, 0, 5, 12, 0, 0)
    const v = toVirtual(task, occTime)
    expect(get(v, 'id')).toBe(
      buildVirtualOccurrenceId({ kind: 'virtual', seriesRootId: 'root-template', slot: occTime }),
    )
  })

  it('preserves duration between dueTime and endTime', () => {
    const task = templateTask({
      dueTime: BASE_MS,
      endTime: BASE_MS + 90 * 60 * 1000,
    })
    const occTime = Date.UTC(2025, 0, 8, 12, 0, 0)
    const v = toVirtual(task, occTime)
    expect(v.dueTime).toBe(occTime)
    expect(v.endTime).toBe(occTime + 90 * 60 * 1000)
  })

  it('sets active status and clears completion metadata', () => {
    const task = templateTask({
      status: TaskStatus.completed,
      completedAt: Date.UTC(2025, 0, 2, 8, 0, 0),
    })
    const v = toVirtual(task, Date.UTC(2025, 0, 4, 12, 0, 0))
    expect(v.status).toBe('active')
    expect(v.completedAt).toBeUndefined()
    expect(v.originalOccurrenceDueTime).toBe(Date.UTC(2025, 0, 4, 12, 0, 0))
  })
})

describe('validate', () => {
  it('accepts valid RRULE fragments', () => {
    expect(validate('FREQ=DAILY;INTERVAL=1')).toEqual({ ok: true })
  })

  it('rejects invalid strings with a reason', () => {
    const result = validate('%%%BAD%%%')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason.length).toBeGreaterThan(0)
    }
  })
})

describe('isOccurrenceSlotSuppressed', () => {
  const morning = Date.UTC(2025, 2, 10, 8, 30, 0)
  const evening = Date.UTC(2025, 2, 10, 20, 0, 0)

  it('matches Exception Occurrences', () => {
    expect(isOccurrenceSlotSuppressed(morning, [morning])).toBe(true)
    expect(isOccurrenceSlotSuppressed(evening, [])).toBe(false)
    expect(isOccurrenceSlotSuppressed(Date.UTC(2025, 2, 11, 1, 0, 0), [])).toBe(false)
  })
})

describe('exceptionOccurrences virtuals', () => {
  it('suppresses only the targeted hourly slot', () => {
    const nowMs = Date.UTC(2025, 0, 1, 12, 0, 0)
    const slot13 = Date.UTC(2025, 0, 1, 13, 0, 0)
    const windowStart = nowMs
    const windowEnd = Date.UTC(2025, 0, 5, 0, 0, 0)
    const anchor = Date.UTC(2025, 0, 1, 12, 0, 0)
    const times = listVirtualOccurrenceTimesForWindow({
      recurrence: {
        rrule: 'FREQ=HOURLY;INTERVAL=1',
        timezone: 'UTC',
        isActive: true,
        rootTaskId: 'r',
        exceptionOccurrences: [slot13],
      },
      templateDueTime: anchor,
      windowStart,
      windowEnd,
      nowMs,
    })
    expect(times.includes(slot13)).toBe(false)
    expect(times.includes(Date.UTC(2025, 0, 1, 14, 0, 0))).toBe(true)
  })

  it('migrateLegacyExceptionDatesToOccurrences promotes legacy days when rule parses', () => {
    const tz = 'UTC'
    const dayJan15 = DateTime.fromObject({ year: 2025, month: 1, day: 15 }, { zone: tz }).startOf('day').toMillis()
    const templateDueTime = Date.UTC(2025, 0, 14, 12, 0, 0)
    const leftover = {
      rrule: 'FREQ=DAILY',
      timezone: tz,
      isActive: true,
      exceptionDates: [dayJan15],
    }
    const migrated = migrateLegacyExceptionDatesToOccurrences(leftover, templateDueTime)
    expect(migrated.exceptionDates ?? []).toEqual([])
    expect(migrated.exceptionOccurrences ?? []).toContain(Date.UTC(2025, 0, 15, 12, 0, 0))
  })
})

describe('normalizeRecurrence', () => {
  it('defaults timezone and normalizes Exception Occurrences', () => {
    const morning = Date.UTC(2025, 4, 1, 10, 0, 0)
    const leftover: RecurrencePersistence = {
      rrule: 'FREQ=WEEKLY',
      timezone: '',
      isActive: true,
      exceptionOccurrences: [morning],
    }
    const normalized = normalizeRecurrence(leftover)
    expect(normalized.timezone).toBe('UTC')
    expect(normalized.exceptionOccurrences).toEqual([morning])
    expect(normalized).not.toHaveProperty('exceptionDates')
  })
})

describe('slot window on Recurrence seam', () => {
  it('does not re-export slotWindowFromRecurrence', () => {
    expect(get(recurrenceExports, 'slotWindowFromRecurrence')).toBeUndefined()
    expect(get(recurrenceExports, 'isRecurrenceActive')).toBeUndefined()
    expect(get(recurrenceExports, 'addExceptionOccurrence')).toBeUndefined()
    expect(get(recurrenceExports, 'hasExceptionOccurrence')).toBeUndefined()
    expect(get(recurrenceExports, 'normalizeExceptionOccurrences')).toBeUndefined()
    expect(get(recurrenceExports, 'removeExceptionOccurrence')).toBeUndefined()
    expect(get(recurrenceExports, 'advance')).toBeUndefined()
  })

  it('does not export unused helpers', () => {
    expect(get(recurrenceExports, 'listVirtualTasksForWindow')).toBeUndefined()
    expect(get(recurrenceExports, 'validateOneSlotPerLocalDay')).toBeUndefined()
  })

  it('keeps migrate on the public seam while Convex still calls it', () => {
    expect(typeof get(recurrenceExports, 'migrateLegacyExceptionDatesToOccurrences')).toBe('function')
  })
})

describe('slotTimelineForWindow', () => {
  it('classifies a daily UTC Series as a Missed Occurrence plus pending current open slot', () => {
    const mar15Utc = Date.UTC(2026, 2, 15)
    const mar16Utc = Date.UTC(2026, 2, 16)
    const nowMs = Date.UTC(2026, 2, 16, 12)
    const head = {
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        rootTaskId: 'r',
      },
      tracking: { trackingIntervals: [{ startAt: mar15Utc }] },
    }
    const timeline = slotTimelineForWindow({
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        rootTaskId: 'r',
      },
      templateDueTime: Date.UTC(2026, 2, 13),
      windowStart: Date.UTC(2026, 2, 14),
      windowEnd: Date.UTC(2026, 2, 17),
      nowMs,
      head,
    })

    expect(timeline.slots).toEqual([
      { slot: mar15Utc, outcome: SLOT_OUTCOME.missed },
      { slot: mar16Utc, outcome: SLOT_OUTCOME.pending },
    ])
    expect(timeline.currentOpenSlot).toEqual({
      slot: mar16Utc,
      outcome: SLOT_OUTCOME.pending,
    })
    expect(get(timeline, 'overviewSlots')).toEqual([
      { slot: mar15Utc, outcome: SLOT_OUTCOME.missed },
      { slot: mar16Utc, outcome: SLOT_OUTCOME.pending },
    ])
  })
})

describe('expansion in the Series timezone', () => {
  const tz = 'Europe/Paris'
  const local = (year: number, month: number, day: number, hour = 0) =>
    DateTime.fromObject({ year, month, day, hour }, { zone: tz }).toMillis()
  const series = (rrule: string): RecurrencePersistence => ({
    rrule,
    timezone: tz,
    isActive: true,
    rootTaskId: 'r',
    exceptionOccurrences: [],
  })

  it('keeps a weekly Thursday Series on local Thursdays when local midnight is Wednesday in UTC', () => {
    const times = listVirtualOccurrenceTimesForWindow({
      recurrence: series('FREQ=WEEKLY;BYDAY=TH'),
      templateDueTime: local(2026, 11, 5),
      windowStart: local(2026, 11, 2),
      windowEnd: local(2026, 11, 20),
      nowMs: local(2026, 11, 2),
      maxOccurrences: 5,
    })
    expect(times).toEqual([local(2026, 11, 12), local(2026, 11, 19)])
  })

  it('moves a monthly Series to the same local day of the month', () => {
    const next = getNextOccurrenceDueTime({
      templateDueTime: local(2026, 11, 5),
      recurrence: series('FREQ=MONTHLY;BYMONTHDAY=5'),
      afterTime: local(2026, 11, 5),
      completedDueTimes: new Set(),
      exceptionOccurrences: [],
    })
    expect(next).toBe(local(2026, 12, 5))
  })

  it('keeps a daily Series at the same wall-clock time across a DST change', () => {
    const times = listVirtualOccurrenceTimesForWindow({
      recurrence: series('FREQ=DAILY'),
      templateDueTime: local(2026, 10, 24, 14),
      windowStart: local(2026, 10, 25),
      windowEnd: local(2026, 10, 27),
      nowMs: local(2026, 10, 24),
    })
    expect(times).toEqual([local(2026, 10, 25, 14), local(2026, 10, 26, 14)])
  })
})
