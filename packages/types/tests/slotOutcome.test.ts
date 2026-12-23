import { describe, expect, it } from 'vitest'
import { assign, compact, forEach, get, last, map, range, some } from 'lodash'
import { ExternalTaskSourceKind, TaskStatus, type Task } from '../index'
import {
  countSlotOutcomes,
  isFutureSlot,
  isSlotOpenForCheckIn,
  isSlotWindowStarted,
  isSubDailySlotRecurrence,
  materializedOccurrence,
  materializedOccurrenceSlot,
  parseSlotOutcome,
  slotTimeline,
  slotWindowEndMs,
  SLOT_OUTCOME,
  type RecurrenceConfig,
} from '../series'

const slotMidnightUtc = Date.UTC(2026, 2, 15)
const previousDayUtc = Date.UTC(2026, 2, 14, 23, 59, 59, 999)
const sameDayNoonUtc = Date.UTC(2026, 2, 15, 12)
const afterLocalDayUtc = Date.UTC(2026, 2, 16)
const mar14Utc = Date.UTC(2026, 2, 14)
const mar15Utc = Date.UTC(2026, 2, 15)
const mar16Utc = Date.UTC(2026, 2, 16)
const noonMar15Utc = Date.UTC(2026, 2, 15, 12)
const noonMar16Utc = Date.UTC(2026, 2, 16, 12)

const wednesdaySlotUtc = Date.UTC(2026, 6, 22)
const mondayUtc = Date.UTC(2026, 6, 20)
const tuesdayNoonUtc = Date.UTC(2026, 6, 21, 12)

const slot9Utc = Date.UTC(2026, 2, 12, 9)
const slot10Utc = Date.UTC(2026, 2, 12, 10)

const seriesRecurrence = (overrides?: Partial<RecurrenceConfig>): RecurrenceConfig =>
  assign({ rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true } satisfies RecurrenceConfig, overrides)

const karineOwnedHead = (
  trackingIntervals: Array<{ startAt: number; endAt?: number }>,
  overrides?: Partial<Pick<Task, 'recurrence' | 'externalSource' | 'tracking'>>,
): Pick<Task, 'recurrence' | 'externalSource' | 'tracking'> =>
  assign(
    {
      recurrence: seriesRecurrence(),
      tracking: { trackingIntervals },
    },
    overrides,
  )

describe('SLOT_OUTCOME', () => {
  it('exports pending, completed, and missed as members', () => {
    expect(SLOT_OUTCOME.pending).toBe('pending')
    expect(SLOT_OUTCOME.completed).toBe('completed')
    expect(SLOT_OUTCOME.missed).toBe('missed')
  })
})

describe('parseSlotOutcome', () => {
  it('returns the known Slot outcome for a stable key', () => {
    expect(parseSlotOutcome('pending')).toBe(SLOT_OUTCOME.pending)
    expect(parseSlotOutcome('completed')).toBe(SLOT_OUTCOME.completed)
    expect(parseSlotOutcome('missed')).toBe(SLOT_OUTCOME.missed)
  })

  it('returns undefined for unknown, null, and non-string values', () => {
    expect(parseSlotOutcome('skipped')).toBeUndefined()
    expect(parseSlotOutcome(null)).toBeUndefined()
    expect(parseSlotOutcome(1)).toBeUndefined()
    expect(parseSlotOutcome({ outcome: 'pending' })).toBeUndefined()
  })
})

describe('materializedOccurrence', () => {
  it('returns slot and completed for a completed member', () => {
    expect(
      materializedOccurrence({
        id: 'member',
        dueTime: 500,
        originalOccurrenceDueTime: 400,
        recurrence: seriesRecurrence({ rootTaskId: 'root' }),
        status: TaskStatus.completed,
      }),
    ).toEqual({ slot: 400, outcome: SLOT_OUTCOME.completed })
  })

  it('returns slot and completed for an archived member with completedAt', () => {
    expect(
      materializedOccurrence({
        id: 'member',
        dueTime: 500,
        originalOccurrenceDueTime: 400,
        recurrence: seriesRecurrence({ rootTaskId: 'root' }),
        status: TaskStatus.archived,
        completedAt: 1_700_000_000_000,
      }),
    ).toEqual({ slot: 400, outcome: SLOT_OUTCOME.completed })
  })

  it('returns slot without outcome for an active member', () => {
    expect(
      materializedOccurrence({
        id: 'member',
        dueTime: 500,
        originalOccurrenceDueTime: 400,
        recurrence: seriesRecurrence({ rootTaskId: 'root' }),
        status: TaskStatus.active,
      }),
    ).toEqual({ slot: 400 })
  })

  it('returns slot without outcome for an archived member without completedAt', () => {
    expect(
      materializedOccurrence({
        id: 'member',
        dueTime: 500,
        originalOccurrenceDueTime: 400,
        recurrence: seriesRecurrence({ rootTaskId: 'root' }),
        status: TaskStatus.archived,
      }),
    ).toEqual({ slot: 400 })
  })

  it('uses dueTime when a member has no originalOccurrenceDueTime', () => {
    expect(
      materializedOccurrence({
        id: 'member',
        dueTime: 500,
        recurrence: seriesRecurrence({ rootTaskId: 'root' }),
        status: TaskStatus.active,
      }),
    ).toEqual({ slot: 500 })
  })

  it('returns undefined when a member has no due times', () => {
    expect(
      materializedOccurrence({
        id: 'member',
        recurrence: seriesRecurrence({ rootTaskId: 'root' }),
        status: TaskStatus.completed,
      }),
    ).toBeUndefined()
  })

  it('returns slot and completed for a completed Series root', () => {
    expect(
      materializedOccurrence({
        id: 'root',
        dueTime: 500,
        originalOccurrenceDueTime: 400,
        recurrence: seriesRecurrence({ rootTaskId: 'root' }),
        status: TaskStatus.completed,
      }),
    ).toEqual({ slot: 500, outcome: SLOT_OUTCOME.completed })
  })

  it('returns slot and completed for a completed Series root when rootTaskId is omitted', () => {
    expect(
      materializedOccurrence({
        id: 'root',
        dueTime: 500,
        recurrence: seriesRecurrence(),
        status: TaskStatus.completed,
      }),
    ).toEqual({ slot: 500, outcome: SLOT_OUTCOME.completed })
  })

  it('returns undefined for an active Series root', () => {
    expect(
      materializedOccurrence({
        id: 'root',
        dueTime: 500,
        originalOccurrenceDueTime: 400,
        recurrence: seriesRecurrence({ rootTaskId: 'root' }),
        status: TaskStatus.active,
      }),
    ).toBeUndefined()
  })

  it('returns undefined for an active Series root when rootTaskId is omitted', () => {
    expect(
      materializedOccurrence({
        id: 'root',
        dueTime: 500,
        recurrence: seriesRecurrence(),
        status: TaskStatus.active,
      }),
    ).toBeUndefined()
  })
})

describe('materializedOccurrenceSlot', () => {
  it('returns originalOccurrenceDueTime for a non-root member when dueTime differs', () => {
    expect(
      materializedOccurrenceSlot({
        id: 'member',
        dueTime: 500,
        originalOccurrenceDueTime: 400,
        recurrence: seriesRecurrence({ rootTaskId: 'root' }),
        status: TaskStatus.active,
      }),
    ).toBe(400)
  })

  it('returns dueTime for a completed Series root', () => {
    expect(
      materializedOccurrenceSlot({
        id: 'root',
        dueTime: 500,
        originalOccurrenceDueTime: 400,
        recurrence: seriesRecurrence({ rootTaskId: 'root' }),
        status: TaskStatus.completed,
      }),
    ).toBe(500)
  })

  it('returns undefined for an active Series root', () => {
    expect(
      materializedOccurrenceSlot({
        id: 'root',
        dueTime: 500,
        originalOccurrenceDueTime: 400,
        recurrence: seriesRecurrence({ rootTaskId: 'root' }),
        status: TaskStatus.active,
      }),
    ).toBeUndefined()
  })

  it('matches materializedOccurrence.slot when a row exists', () => {
    const task = {
      id: 'member',
      dueTime: 500,
      originalOccurrenceDueTime: 400,
      recurrence: seriesRecurrence({ rootTaskId: 'root' }),
      status: TaskStatus.completed,
    }
    expect(materializedOccurrenceSlot(task)).toBe(get(materializedOccurrence(task), 'slot'))
  })
})

describe('slotTimeline', () => {
  it('drops a daily UTC Slot whose local window has not started', () => {
    const timeline = slotTimeline({
      scheduledTimes: [slotMidnightUtc],
      nowMs: previousDayUtc,
      head: karineOwnedHead([{ startAt: slotMidnightUtc }]),
    })
    expect(timeline.slots).toEqual([])
    expect(timeline.currentOpenSlot).toBeNull()
  })

  it('keeps a daily UTC Slot pending while the local day window is open even in Tracking Interval', () => {
    const timeline = slotTimeline({
      scheduledTimes: [slotMidnightUtc],
      nowMs: sameDayNoonUtc,
      head: karineOwnedHead([{ startAt: slotMidnightUtc }]),
    })
    expect(timeline.slots).toEqual([{ slot: slotMidnightUtc, outcome: SLOT_OUTCOME.pending }])
    expect(timeline.currentOpenSlot).toEqual({
      slot: slotMidnightUtc,
      outcome: SLOT_OUTCOME.pending,
    })
  })

  it('classifies a daily UTC Slot as a Missed Occurrence after local day end for a Karine-owned Series head with Tracking Intervals', () => {
    const timeline = slotTimeline({
      scheduledTimes: [slotMidnightUtc],
      nowMs: afterLocalDayUtc,
      head: karineOwnedHead([{ startAt: slotMidnightUtc }]),
    })
    expect(timeline.slots).toEqual([{ slot: slotMidnightUtc, outcome: SLOT_OUTCOME.missed }])
    expect(timeline.currentOpenSlot).toBeNull()
  })

  it('does not emit a Missed Occurrence for a Google Event Series head even with Tracking Intervals', () => {
    const timeline = slotTimeline({
      scheduledTimes: [slotMidnightUtc],
      nowMs: afterLocalDayUtc,
      head: karineOwnedHead([{ startAt: slotMidnightUtc }], {
        externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
      }),
    })
    expect(timeline.slots).toEqual([])
    expect(timeline.currentOpenSlot).toBeNull()
  })

  it('emits a historical Missed Occurrence for a Paused Series head inside closed Tracking Intervals', () => {
    const timeline = slotTimeline({
      scheduledTimes: [slotMidnightUtc],
      nowMs: afterLocalDayUtc,
      head: karineOwnedHead([{ startAt: slotMidnightUtc, endAt: afterLocalDayUtc }], {
        recurrence: seriesRecurrence({ isActive: false }),
      }),
    })
    expect(timeline.slots).toEqual([{ slot: slotMidnightUtc, outcome: SLOT_OUTCOME.missed }])
    expect(timeline.currentOpenSlot).toBeNull()
  })

  it('does not classify a closed daily UTC Slot as a Missed Occurrence when outside Tracking Intervals', () => {
    const timeline = slotTimeline({
      scheduledTimes: [slotMidnightUtc],
      nowMs: afterLocalDayUtc,
      head: karineOwnedHead([]),
    })
    expect(timeline.slots).toEqual([])
    expect(timeline.currentOpenSlot).toBeNull()
  })

  it('treats Tracking Intervals as half-open [startAt, endAt) for Missed Occurrence', () => {
    const startAt = Date.UTC(2026, 2, 10)
    const inside = Date.UTC(2026, 2, 12)
    const endAt = Date.UTC(2026, 2, 15)
    const beforeStart = Date.UTC(2026, 2, 9)
    const timeline = slotTimeline({
      scheduledTimes: [beforeStart, startAt, inside, endAt],
      nowMs: Date.UTC(2026, 2, 20),
      head: karineOwnedHead([{ startAt, endAt }]),
    })
    expect(timeline.slots).toEqual([
      { slot: startAt, outcome: SLOT_OUTCOME.missed },
      { slot: inside, outcome: SLOT_OUTCOME.missed },
    ])
    expect(timeline.currentOpenSlot).toBeNull()
  })

  it('lets a materialized completed Slot win while the window is open', () => {
    const timeline = slotTimeline({
      scheduledTimes: [slotMidnightUtc],
      nowMs: sameDayNoonUtc,
      head: karineOwnedHead([{ startAt: slotMidnightUtc }]),
      materialized: [{ slot: slotMidnightUtc, outcome: SLOT_OUTCOME.completed }],
    })
    expect(timeline.slots).toEqual([{ slot: slotMidnightUtc, outcome: SLOT_OUTCOME.completed }])
    expect(timeline.currentOpenSlot).toBeNull()
  })

  it('classifies a materialized Slot that omits outcome from the window', () => {
    const timeline = slotTimeline({
      scheduledTimes: [slotMidnightUtc],
      nowMs: afterLocalDayUtc,
      head: karineOwnedHead([{ startAt: slotMidnightUtc }]),
      materialized: [{ slot: slotMidnightUtc }],
    })
    expect(timeline.slots).toEqual([{ slot: slotMidnightUtc, outcome: SLOT_OUTCOME.missed }])
    expect(timeline.currentOpenSlot).toBeNull()
  })

  it('closes a sub-daily Slot at the next scheduled Slot and leaves it open at next Slot - 1', () => {
    const head = karineOwnedHead([{ startAt: slot9Utc }], { recurrence: seriesRecurrence({ rrule: 'FREQ=HOURLY' }) })
    const stillOpen = slotTimeline({
      scheduledTimes: [slot9Utc],
      nowMs: slot10Utc - 1,
      head,
      trailingNextSlotMs: slot10Utc,
    })
    expect(stillOpen.slots).toEqual([{ slot: slot9Utc, outcome: SLOT_OUTCOME.pending }])
    expect(get(stillOpen, 'currentOpenSlot.slot')).toBe(slot9Utc)

    const closed = slotTimeline({
      scheduledTimes: [slot9Utc],
      nowMs: slot10Utc,
      head,
      trailingNextSlotMs: slot10Utc,
    })
    expect(closed.slots).toEqual([{ slot: slot9Utc, outcome: SLOT_OUTCOME.missed }])
    expect(closed.currentOpenSlot).toBeNull()
  })

  it('starts a weekly window at local start of the scheduled day, not Monday', () => {
    const facts = {
      scheduledTimes: [wednesdaySlotUtc],
      head: karineOwnedHead([{ startAt: wednesdaySlotUtc }], {
        recurrence: seriesRecurrence({ rrule: 'FREQ=WEEKLY' }),
      }),
    }

    const beforeScheduledDay = slotTimeline({ ...facts, nowMs: wednesdaySlotUtc - 1 })
    expect(beforeScheduledDay.slots).toEqual([])
    expect(beforeScheduledDay.currentOpenSlot).toBeNull()

    const monday = slotTimeline({ ...facts, nowMs: mondayUtc })
    expect(monday.slots).toEqual([])
    expect(monday.currentOpenSlot).toBeNull()

    const tuesdayNoon = slotTimeline({ ...facts, nowMs: tuesdayNoonUtc })
    expect(tuesdayNoon.slots).toEqual([])
    expect(tuesdayNoon.currentOpenSlot).toBeNull()

    const scheduledDay = slotTimeline({ ...facts, nowMs: wednesdaySlotUtc })
    expect(scheduledDay.slots).toEqual([{ slot: wednesdaySlotUtc, outcome: SLOT_OUTCOME.pending }])
    expect(scheduledDay.currentOpenSlot).toEqual({
      slot: wednesdaySlotUtc,
      outcome: SLOT_OUTCOME.pending,
    })
  })

  it('ends a monthly window at local month end', () => {
    const monthEnd = Date.UTC(2026, 2, 31, 23, 59, 59, 999)
    const aprilStart = Date.UTC(2026, 3, 1)
    const facts = {
      scheduledTimes: [slotMidnightUtc],
      head: karineOwnedHead([{ startAt: slotMidnightUtc }], {
        recurrence: seriesRecurrence({ rrule: 'FREQ=MONTHLY' }),
      }),
    }

    const beforeStart = slotTimeline({ ...facts, nowMs: slotMidnightUtc - 1 })
    expect(beforeStart.slots).toEqual([])
    expect(beforeStart.currentOpenSlot).toBeNull()

    const atStart = slotTimeline({ ...facts, nowMs: slotMidnightUtc })
    expect(atStart.slots).toEqual([{ slot: slotMidnightUtc, outcome: SLOT_OUTCOME.pending }])
    expect(atStart.currentOpenSlot).toEqual({
      slot: slotMidnightUtc,
      outcome: SLOT_OUTCOME.pending,
    })

    const atMonthEnd = slotTimeline({ ...facts, nowMs: monthEnd })
    expect(atMonthEnd.slots).toEqual([{ slot: slotMidnightUtc, outcome: SLOT_OUTCOME.pending }])
    expect(atMonthEnd.currentOpenSlot).toEqual({
      slot: slotMidnightUtc,
      outcome: SLOT_OUTCOME.pending,
    })

    const afterMonth = slotTimeline({ ...facts, nowMs: aprilStart })
    expect(afterMonth.slots).toEqual([{ slot: slotMidnightUtc, outcome: SLOT_OUTCOME.missed }])
    expect(afterMonth.currentOpenSlot).toBeNull()
  })

  it('ends a quarterly window at local quarter end', () => {
    const februarySlotUtc = Date.UTC(2026, 1, 10, 9)
    const quarterEnd = Date.UTC(2026, 2, 31, 23, 59, 59, 999)
    const afterQuarter = Date.UTC(2026, 3, 1)
    const facts = {
      scheduledTimes: [februarySlotUtc],
      head: karineOwnedHead([{ startAt: februarySlotUtc }], {
        recurrence: seriesRecurrence({ rrule: 'FREQ=MONTHLY;INTERVAL=3' }),
      }),
    }

    const atQuarterEnd = slotTimeline({ ...facts, nowMs: quarterEnd })
    expect(atQuarterEnd.slots).toEqual([{ slot: februarySlotUtc, outcome: SLOT_OUTCOME.pending }])
    expect(atQuarterEnd.currentOpenSlot).toEqual({
      slot: februarySlotUtc,
      outcome: SLOT_OUTCOME.pending,
    })

    const afterQuarterEnd = slotTimeline({ ...facts, nowMs: afterQuarter })
    expect(afterQuarterEnd.slots).toEqual([{ slot: februarySlotUtc, outcome: SLOT_OUTCOME.missed }])
    expect(afterQuarterEnd.currentOpenSlot).toBeNull()
  })

  it('ends a yearly window at local year end', () => {
    const juneSlotUtc = Date.UTC(2026, 5, 15, 9)
    const yearEnd = Date.UTC(2026, 11, 31, 23, 59, 59, 999)
    const nextYear = Date.UTC(2027, 0, 1)
    const facts = {
      scheduledTimes: [juneSlotUtc],
      head: karineOwnedHead([{ startAt: juneSlotUtc }], {
        recurrence: seriesRecurrence({ rrule: 'FREQ=YEARLY' }),
      }),
    }

    const atYearEnd = slotTimeline({ ...facts, nowMs: yearEnd })
    expect(atYearEnd.slots).toEqual([{ slot: juneSlotUtc, outcome: SLOT_OUTCOME.pending }])
    expect(atYearEnd.currentOpenSlot).toEqual({
      slot: juneSlotUtc,
      outcome: SLOT_OUTCOME.pending,
    })

    const afterYear = slotTimeline({ ...facts, nowMs: nextYear })
    expect(afterYear.slots).toEqual([{ slot: juneSlotUtc, outcome: SLOT_OUTCOME.missed }])
    expect(afterYear.currentOpenSlot).toBeNull()
  })

  it('keeps a daily UTC Slot pending through local end of the scheduled day', () => {
    const endOfScheduledDay = Date.UTC(2026, 2, 15, 23, 59, 59, 999)
    const facts = {
      scheduledTimes: [slotMidnightUtc],
      head: karineOwnedHead([{ startAt: slotMidnightUtc }]),
    }

    const atEnd = slotTimeline({ ...facts, nowMs: endOfScheduledDay })
    expect(atEnd.slots).toEqual([{ slot: slotMidnightUtc, outcome: SLOT_OUTCOME.pending }])
    expect(atEnd.currentOpenSlot).toEqual({
      slot: slotMidnightUtc,
      outcome: SLOT_OUTCOME.pending,
    })
  })

  it('ends a weekly window at local end of the ISO week', () => {
    const weekEnd = Date.UTC(2026, 6, 26, 23, 59, 59, 999)
    const afterWeek = Date.UTC(2026, 6, 27)
    const facts = {
      scheduledTimes: [wednesdaySlotUtc],
      head: karineOwnedHead([{ startAt: wednesdaySlotUtc }], {
        recurrence: seriesRecurrence({ rrule: 'FREQ=WEEKLY' }),
      }),
    }

    const atWeekEnd = slotTimeline({ ...facts, nowMs: weekEnd })
    expect(atWeekEnd.slots).toEqual([{ slot: wednesdaySlotUtc, outcome: SLOT_OUTCOME.pending }])
    expect(atWeekEnd.currentOpenSlot).toEqual({
      slot: wednesdaySlotUtc,
      outcome: SLOT_OUTCOME.pending,
    })

    const afterWeekEnd = slotTimeline({ ...facts, nowMs: afterWeek })
    expect(afterWeekEnd.slots).toEqual([{ slot: wednesdaySlotUtc, outcome: SLOT_OUTCOME.missed }])
    expect(afterWeekEnd.currentOpenSlot).toBeNull()
  })

  it('starts hourly, minutely, and secondly windows at the slot instant', () => {
    forEach(
      [{ rrule: 'FREQ=HOURLY', trailingNextSlotMs: slot10Utc }, { rrule: 'FREQ=MINUTELY' }, { rrule: 'FREQ=SECONDLY' }],
      (row) => {
        const head = karineOwnedHead([{ startAt: slot9Utc }], {
          recurrence: seriesRecurrence({ rrule: get(row, 'rrule') }),
        })
        const before = slotTimeline({
          scheduledTimes: [slot9Utc],
          nowMs: slot9Utc - 1,
          head,
        })
        expect(before.slots).toEqual([])
        expect(before.currentOpenSlot).toBeNull()

        const at = slotTimeline({
          scheduledTimes: [slot9Utc],
          nowMs: slot9Utc,
          head,
          trailingNextSlotMs: get(row, 'trailingNextSlotMs'),
        })
        expect(at.slots).toEqual([{ slot: slot9Utc, outcome: SLOT_OUTCOME.pending }])
        expect(at.currentOpenSlot).toEqual({
          slot: slot9Utc,
          outcome: SLOT_OUTCOME.pending,
        })
      },
    )
  })

  it('opens a daily Slot at local midnight in Recurrence timezone and falls back to UTC', () => {
    const nyHead = karineOwnedHead([{ startAt: sameDayNoonUtc }], {
      recurrence: seriesRecurrence({ timezone: 'America/New_York' }),
    })
    const emptyTimezoneHead = karineOwnedHead([{ startAt: slotMidnightUtc }], {
      recurrence: seriesRecurrence({ timezone: '' }),
    })
    const twoAmUtc = Date.UTC(2026, 2, 15, 2)
    const nyLocalMidnight = Date.UTC(2026, 2, 15, 4)
    const nyDayEnd = Date.UTC(2026, 2, 16, 3, 59, 59, 999)
    const afterNyDay = Date.UTC(2026, 2, 16, 4)

    const utcAtTwoAm = slotTimeline({
      scheduledTimes: [sameDayNoonUtc],
      nowMs: twoAmUtc,
      head: karineOwnedHead([{ startAt: sameDayNoonUtc }]),
    })
    expect(utcAtTwoAm.slots).toEqual([{ slot: sameDayNoonUtc, outcome: SLOT_OUTCOME.pending }])
    expect(utcAtTwoAm.currentOpenSlot).toEqual({
      slot: sameDayNoonUtc,
      outcome: SLOT_OUTCOME.pending,
    })

    const nyBeforeMidnight = slotTimeline({
      scheduledTimes: [sameDayNoonUtc],
      nowMs: twoAmUtc,
      head: nyHead,
    })
    expect(nyBeforeMidnight.slots).toEqual([])
    expect(nyBeforeMidnight.currentOpenSlot).toBeNull()

    const nyAtMidnight = slotTimeline({
      scheduledTimes: [sameDayNoonUtc],
      nowMs: nyLocalMidnight,
      head: nyHead,
    })
    expect(nyAtMidnight.slots).toEqual([{ slot: sameDayNoonUtc, outcome: SLOT_OUTCOME.pending }])
    expect(nyAtMidnight.currentOpenSlot).toEqual({
      slot: sameDayNoonUtc,
      outcome: SLOT_OUTCOME.pending,
    })

    const nyAtDayEnd = slotTimeline({
      scheduledTimes: [sameDayNoonUtc],
      nowMs: nyDayEnd,
      head: nyHead,
    })
    expect(nyAtDayEnd.slots).toEqual([{ slot: sameDayNoonUtc, outcome: SLOT_OUTCOME.pending }])
    expect(nyAtDayEnd.currentOpenSlot).toEqual({
      slot: sameDayNoonUtc,
      outcome: SLOT_OUTCOME.pending,
    })

    const nyAfterDay = slotTimeline({
      scheduledTimes: [sameDayNoonUtc],
      nowMs: afterNyDay,
      head: nyHead,
    })
    expect(nyAfterDay.slots).toEqual([{ slot: sameDayNoonUtc, outcome: SLOT_OUTCOME.missed }])
    expect(nyAfterDay.currentOpenSlot).toBeNull()

    const emptyBefore = slotTimeline({
      scheduledTimes: [slotMidnightUtc],
      nowMs: previousDayUtc,
      head: emptyTimezoneHead,
    })
    expect(emptyBefore.slots).toEqual([])
    expect(emptyBefore.currentOpenSlot).toBeNull()

    const emptyAt = slotTimeline({
      scheduledTimes: [slotMidnightUtc],
      nowMs: slotMidnightUtc,
      head: emptyTimezoneHead,
    })
    expect(emptyAt.slots).toEqual([{ slot: slotMidnightUtc, outcome: SLOT_OUTCOME.pending }])
    expect(emptyAt.currentOpenSlot).toEqual({
      slot: slotMidnightUtc,
      outcome: SLOT_OUTCOME.pending,
    })
  })

  it('drops a closed Slot outside Tracking Intervals and keeps the Missed Occurrence plus pending current open slot', () => {
    const facts = {
      scheduledTimes: [mar14Utc, mar15Utc, mar16Utc],
      nowMs: noonMar16Utc,
      head: karineOwnedHead([{ startAt: mar15Utc }]),
    }
    const timeline = slotTimeline(facts)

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

  it('does not let a completed Slot outside Tracking Intervals enter slots or the Habits overview strip', () => {
    const facts = {
      scheduledTimes: [mar14Utc, mar15Utc, mar16Utc],
      nowMs: noonMar16Utc,
      head: karineOwnedHead([{ startAt: mar15Utc }]),
      materialized: [{ slot: mar14Utc, outcome: SLOT_OUTCOME.completed }],
    }
    const timeline = slotTimeline(facts)

    expect(timeline.slots).toEqual([
      { slot: mar15Utc, outcome: SLOT_OUTCOME.missed },
      { slot: mar16Utc, outcome: SLOT_OUTCOME.pending },
    ])
    expect(get(timeline, 'overviewSlots')).toEqual([
      { slot: mar15Utc, outcome: SLOT_OUTCOME.missed },
      { slot: mar16Utc, outcome: SLOT_OUTCOME.pending },
    ])
  })

  it('keeps a completed current Slot in the open window instead of collapsing to no slots', () => {
    const completedCurrent = Date.UTC(2026, 2, 16, 9)
    const nowMs = Date.UTC(2026, 2, 16, 18)
    const trackingStartAfterSlot = Date.UTC(2026, 2, 16, 12)
    const collapsed = slotTimeline({
      scheduledTimes: [mar15Utc],
      nowMs,
      head: karineOwnedHead([{ startAt: trackingStartAfterSlot }]),
      materialized: [{ slot: completedCurrent, outcome: SLOT_OUTCOME.completed }],
    })

    expect(collapsed.slots).toEqual([{ slot: completedCurrent, outcome: SLOT_OUTCOME.completed }])
    expect(get(collapsed, 'overviewSlots')).toEqual(collapsed.slots)
    expect(countSlotOutcomes(get(collapsed, 'overviewSlots'))).toEqual({
      completed: 1,
      missed: 0,
      pending: 0,
    })
    expect(collapsed.currentOpenSlot).toBeNull()

    const trackingGapEnd = Date.UTC(2026, 2, 16, 8)
    const withEarlierSlot = slotTimeline({
      scheduledTimes: [mar15Utc],
      nowMs,
      head: karineOwnedHead([{ startAt: mar15Utc, endAt: trackingGapEnd }, { startAt: trackingStartAfterSlot }]),
      materialized: [{ slot: completedCurrent, outcome: SLOT_OUTCOME.completed }],
    })

    expect(withEarlierSlot.slots).toEqual([
      { slot: mar15Utc, outcome: SLOT_OUTCOME.missed },
      { slot: completedCurrent, outcome: SLOT_OUTCOME.completed },
    ])
    expect(countSlotOutcomes(get(withEarlierSlot, 'overviewSlots'))).toEqual({
      completed: 1,
      missed: 1,
      pending: 0,
    })
  })

  it('drops a future daily Slot whose window has not started from slots, overview, and current open slot', () => {
    const mar17Utc = Date.UTC(2026, 2, 17)
    const facts = {
      scheduledTimes: [mar15Utc, mar16Utc, mar17Utc],
      nowMs: noonMar16Utc,
      head: karineOwnedHead([{ startAt: mar15Utc }]),
    }
    const timeline = slotTimeline(facts)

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

  it('keeps the 09:00 hourly Slot pending from the 10:00 neighbor without a trailing next', () => {
    const now930Utc = Date.UTC(2026, 2, 12, 9, 30)
    const facts = {
      scheduledTimes: [slot9Utc, slot10Utc],
      nowMs: now930Utc,
      head: karineOwnedHead([{ startAt: slot9Utc }], { recurrence: seriesRecurrence({ rrule: 'FREQ=HOURLY' }) }),
    }
    const timeline = slotTimeline(facts)

    expect(timeline.slots).toEqual([{ slot: slot9Utc, outcome: SLOT_OUTCOME.pending }])
    expect(timeline.currentOpenSlot).toEqual({
      slot: slot9Utc,
      outcome: SLOT_OUTCOME.pending,
    })
    expect(get(timeline, 'overviewSlots')).toEqual([{ slot: slot9Utc, outcome: SLOT_OUTCOME.pending }])
  })

  it('classifies hourly Slots from neighbors: 09:00 is a Missed Occurrence and 10:00 is the pending current open slot at 10:00', () => {
    const timeline = slotTimeline({
      scheduledTimes: [slot10Utc, slot9Utc],
      nowMs: slot10Utc,
      head: karineOwnedHead([{ startAt: slot9Utc }], { recurrence: seriesRecurrence({ rrule: 'FREQ=HOURLY' }) }),
    })

    expect(timeline.slots).toEqual([
      { slot: slot9Utc, outcome: SLOT_OUTCOME.missed },
      { slot: slot10Utc, outcome: SLOT_OUTCOME.pending },
    ])
    expect(timeline.currentOpenSlot).toEqual({
      slot: slot10Utc,
      outcome: SLOT_OUTCOME.pending,
    })
  })

  it('closes the trailing hourly Slot at trailingNextSlotMs and leaves it open at trailingNextSlotMs - 1', () => {
    const horizonUtc = Date.UTC(2026, 2, 12, 11)
    const hourlyHead = karineOwnedHead([{ startAt: slot9Utc }], {
      recurrence: seriesRecurrence({ rrule: 'FREQ=HOURLY' }),
    })
    const stillOpen = slotTimeline({
      scheduledTimes: [slot10Utc],
      nowMs: horizonUtc - 1,
      head: hourlyHead,
      trailingNextSlotMs: horizonUtc,
    })
    expect(stillOpen.slots).toEqual([{ slot: slot10Utc, outcome: SLOT_OUTCOME.pending }])
    expect(get(stillOpen, 'currentOpenSlot.slot')).toBe(slot10Utc)

    const closed = slotTimeline({
      scheduledTimes: [slot10Utc],
      nowMs: horizonUtc,
      head: hourlyHead,
      trailingNextSlotMs: horizonUtc,
    })
    expect(closed.slots).toEqual([{ slot: slot10Utc, outcome: SLOT_OUTCOME.missed }])
    expect(closed.currentOpenSlot).toBeNull()
  })

  it('pins next-slot neighbors from unique scheduled times: duplicates share one next Slot, and the trailing Slot uses trailingNextSlotMs', () => {
    const horizonUtc = Date.UTC(2026, 2, 12, 11)
    const hourlyHead = karineOwnedHead([{ startAt: slot9Utc }], {
      recurrence: seriesRecurrence({ rrule: 'FREQ=HOURLY' }),
    })

    const fromNeighbor = slotTimeline({
      scheduledTimes: [slot9Utc, slot9Utc, slot10Utc],
      nowMs: slot10Utc,
      head: hourlyHead,
    })
    expect(fromNeighbor.slots).toEqual([
      { slot: slot9Utc, outcome: SLOT_OUTCOME.missed },
      { slot: slot10Utc, outcome: SLOT_OUTCOME.pending },
    ])
    expect(fromNeighbor.currentOpenSlot).toEqual({
      slot: slot10Utc,
      outcome: SLOT_OUTCOME.pending,
    })

    const trailingClosed = slotTimeline({
      scheduledTimes: [slot10Utc, slot10Utc],
      nowMs: horizonUtc,
      head: hourlyHead,
      trailingNextSlotMs: horizonUtc,
    })
    expect(trailingClosed.slots).toEqual([{ slot: slot10Utc, outcome: SLOT_OUTCOME.missed }])
    expect(trailingClosed.currentOpenSlot).toBeNull()

    const trailingOpen = slotTimeline({
      scheduledTimes: [slot9Utc, slot9Utc],
      nowMs: horizonUtc - 1,
      head: hourlyHead,
      trailingNextSlotMs: horizonUtc,
    })
    expect(trailingOpen.slots).toEqual([{ slot: slot9Utc, outcome: SLOT_OUTCOME.pending }])
    expect(get(trailingOpen, 'currentOpenSlot.slot')).toBe(slot9Utc)
  })

  it('picks the latest pending Slot whose window is still open as the current open slot', () => {
    const timeline = slotTimeline({
      scheduledTimes: [mar14Utc, mar15Utc, mar16Utc],
      nowMs: noonMar15Utc,
      head: karineOwnedHead([{ startAt: mar14Utc }]),
    })

    expect(timeline.currentOpenSlot).toEqual({
      slot: mar15Utc,
      outcome: SLOT_OUTCOME.pending,
    })
    expect(timeline.slots).toEqual([
      { slot: mar14Utc, outcome: SLOT_OUTCOME.missed },
      { slot: mar15Utc, outcome: SLOT_OUTCOME.pending },
    ])
  })

  it('limits the Habits overview strip to 14 past and current Slots and excludes a future Slot', () => {
    const scheduledTimes = map(range(1, 22), (day) => Date.UTC(2026, 2, day, 7))
    const nowMs = Date.UTC(2026, 2, 20, 12)
    const facts = {
      scheduledTimes,
      nowMs,
      head: karineOwnedHead([{ startAt: Date.UTC(2026, 2, 1) }]),
    }
    const timeline = slotTimeline(facts)
    const overviewSlots = get(timeline, 'overviewSlots')

    expect(overviewSlots).toHaveLength(14)
    expect(get(last(overviewSlots), 'slot')).toBe(Date.UTC(2026, 2, 20, 7))
    expect(get(overviewSlots, [0, 'slot'])).toBe(Date.UTC(2026, 2, 7, 7))
    expect(some(overviewSlots, (slot) => get(slot, 'slot') === Date.UTC(2026, 2, 21, 7))).toBe(false)
  })

  it('classifies completed, Missed Occurrence, and pending current open slot from Series member Tasks', () => {
    const completedMember = {
      id: 'member',
      dueTime: mar15Utc,
      originalOccurrenceDueTime: mar14Utc,
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, rootTaskId: 'root' },
      status: TaskStatus.completed,
    }
    const facts = {
      scheduledTimes: [mar14Utc, mar15Utc, mar16Utc],
      nowMs: noonMar16Utc,
      head: karineOwnedHead([{ startAt: mar14Utc }]),
      materialized: compact([materializedOccurrence(completedMember)]),
    }
    const timeline = slotTimeline(facts)
    expect(timeline.slots).toEqual([
      { slot: mar14Utc, outcome: SLOT_OUTCOME.completed },
      { slot: mar15Utc, outcome: SLOT_OUTCOME.missed },
      { slot: mar16Utc, outcome: SLOT_OUTCOME.pending },
    ])
    expect(timeline.currentOpenSlot).toEqual({
      slot: mar16Utc,
      outcome: SLOT_OUTCOME.pending,
    })
    expect(get(timeline, 'overviewSlots')).toEqual(timeline.slots)
  })
})

describe('isSubDailySlotRecurrence', () => {
  it('is true for hourly, minutely, and secondly Recurrence', () => {
    expect(
      map(['FREQ=HOURLY', 'FREQ=MINUTELY', 'FREQ=SECONDLY'], (rrule) =>
        isSubDailySlotRecurrence({ rrule, timezone: 'UTC' }),
      ),
    ).toEqual([true, true, true])
  })

  it('is false for daily Recurrence', () => {
    expect(isSubDailySlotRecurrence({ rrule: 'FREQ=DAILY', timezone: 'UTC' })).toBe(false)
  })
})

describe('isSlotWindowStarted', () => {
  const dailyUtc = { rrule: 'FREQ=DAILY', timezone: 'UTC' }
  const weeklyUtc = { rrule: 'FREQ=WEEKLY', timezone: 'UTC' }
  const hourlyUtc = { rrule: 'FREQ=HOURLY', timezone: 'UTC' }
  const dailyNy = { rrule: 'FREQ=DAILY', timezone: 'America/New_York' }
  const dailyEmptyTimezone = { rrule: 'FREQ=DAILY', timezone: '' }

  it('starts a daily UTC Slot at local start of the scheduled calendar day', () => {
    expect(isSlotWindowStarted(slotMidnightUtc, dailyUtc, previousDayUtc)).toBe(false)
    expect(isSlotWindowStarted(slotMidnightUtc, dailyUtc, slotMidnightUtc)).toBe(true)
    expect(isSlotWindowStarted(sameDayNoonUtc, dailyUtc, Date.UTC(2026, 2, 15) - 1)).toBe(false)
    expect(isSlotWindowStarted(sameDayNoonUtc, dailyUtc, Date.UTC(2026, 2, 15))).toBe(true)
  })

  it('does not start a weekly Wednesday Slot on Monday', () => {
    expect(isSlotWindowStarted(wednesdaySlotUtc, weeklyUtc, mondayUtc)).toBe(false)
    expect(isSlotWindowStarted(wednesdaySlotUtc, weeklyUtc, Date.UTC(2026, 6, 22) - 1)).toBe(false)
    expect(isSlotWindowStarted(wednesdaySlotUtc, weeklyUtc, Date.UTC(2026, 6, 22))).toBe(true)
  })

  it('starts an hourly Slot at the Slot instant', () => {
    expect(isSlotWindowStarted(slot9Utc, hourlyUtc, Date.UTC(2026, 2, 12, 9) - 1)).toBe(false)
    expect(isSlotWindowStarted(slot9Utc, hourlyUtc, Date.UTC(2026, 2, 12, 9))).toBe(true)
  })

  it('opens a daily Slot at local midnight in Recurrence timezone and falls back to UTC', () => {
    expect(isSlotWindowStarted(sameDayNoonUtc, dailyNy, Date.UTC(2026, 2, 15, 4) - 1)).toBe(false)
    expect(isSlotWindowStarted(sameDayNoonUtc, dailyNy, Date.UTC(2026, 2, 15, 4))).toBe(true)
    expect(isSlotWindowStarted(slotMidnightUtc, dailyEmptyTimezone, Date.UTC(2026, 2, 15) - 1)).toBe(false)
    expect(isSlotWindowStarted(slotMidnightUtc, dailyEmptyTimezone, Date.UTC(2026, 2, 15))).toBe(true)
  })
})

describe('isSlotOpenForCheckIn', () => {
  const dailyUtc = { rrule: 'FREQ=DAILY', timezone: 'UTC' }
  const weeklyUtc = { rrule: 'FREQ=WEEKLY', timezone: 'UTC' }
  const monthlyUtc = { rrule: 'FREQ=MONTHLY', timezone: 'UTC' }
  const quarterlyUtc = { rrule: 'FREQ=MONTHLY;INTERVAL=3', timezone: 'UTC' }
  const yearlyUtc = { rrule: 'FREQ=YEARLY', timezone: 'UTC' }
  const hourlyUtc = { rrule: 'FREQ=HOURLY', timezone: 'UTC' }
  const februarySlotUtc = Date.UTC(2026, 1, 10, 9)
  const juneSlotUtc = Date.UTC(2026, 5, 15, 9)

  it('keeps an hourly Slot open at the Slot instant and closed at the next Slot', () => {
    expect(isSlotOpenForCheckIn(slot9Utc, hourlyUtc, slot9Utc, slot10Utc)).toBe(true)
    expect(isSlotOpenForCheckIn(slot9Utc, hourlyUtc, slot10Utc, slot10Utc)).toBe(false)
  })

  it('keeps a daily UTC Slot open from local start of the scheduled calendar day through local day end', () => {
    expect(isSlotOpenForCheckIn(slotMidnightUtc, dailyUtc, Date.UTC(2026, 2, 15))).toBe(true)
    expect(isSlotOpenForCheckIn(sameDayNoonUtc, dailyUtc, Date.UTC(2026, 2, 15))).toBe(true)
    expect(isSlotOpenForCheckIn(slotMidnightUtc, dailyUtc, Date.UTC(2026, 2, 15, 23, 59, 59, 999))).toBe(true)
    expect(isSlotOpenForCheckIn(slotMidnightUtc, dailyUtc, Date.UTC(2026, 2, 16))).toBe(false)
  })

  it('keeps a weekly Wednesday Slot open through local end of the ISO week', () => {
    expect(isSlotOpenForCheckIn(wednesdaySlotUtc, weeklyUtc, Date.UTC(2026, 6, 26, 23, 59, 59, 999))).toBe(true)
    expect(isSlotOpenForCheckIn(wednesdaySlotUtc, weeklyUtc, Date.UTC(2026, 6, 27))).toBe(false)
  })

  it('keeps a monthly Slot open through local month end', () => {
    expect(isSlotOpenForCheckIn(slotMidnightUtc, monthlyUtc, Date.UTC(2026, 2, 31, 23, 59, 59, 999))).toBe(true)
    expect(isSlotOpenForCheckIn(slotMidnightUtc, monthlyUtc, Date.UTC(2026, 3, 1))).toBe(false)
  })

  it('keeps a quarterly Slot open through local quarter end', () => {
    expect(isSlotOpenForCheckIn(februarySlotUtc, quarterlyUtc, Date.UTC(2026, 2, 31, 23, 59, 59, 999))).toBe(true)
    expect(isSlotOpenForCheckIn(februarySlotUtc, quarterlyUtc, Date.UTC(2026, 3, 1))).toBe(false)
  })

  it('keeps a yearly Slot open through local year end', () => {
    expect(isSlotOpenForCheckIn(juneSlotUtc, yearlyUtc, Date.UTC(2026, 11, 31, 23, 59, 59, 999))).toBe(true)
    expect(isSlotOpenForCheckIn(juneSlotUtc, yearlyUtc, Date.UTC(2027, 0, 1))).toBe(false)
  })
})

describe('slotWindowEndMs', () => {
  const dailyUtc = { rrule: 'FREQ=DAILY', timezone: 'UTC' }
  const weeklyUtc = { rrule: 'FREQ=WEEKLY', timezone: 'UTC' }
  const monthlyUtc = { rrule: 'FREQ=MONTHLY', timezone: 'UTC' }
  const quarterlyUtc = { rrule: 'FREQ=MONTHLY;INTERVAL=3', timezone: 'UTC' }
  const quarterlyNy = { rrule: 'FREQ=MONTHLY;INTERVAL=3', timezone: 'America/New_York' }
  const yearlyUtc = { rrule: 'FREQ=YEARLY', timezone: 'UTC' }
  const hourlyUtc = { rrule: 'FREQ=HOURLY', timezone: 'UTC' }
  const dailyNy = { rrule: 'FREQ=DAILY', timezone: 'America/New_York' }
  const dailyEmptyTimezone = { rrule: 'FREQ=DAILY', timezone: '' }
  const februarySlotUtc = Date.UTC(2026, 1, 10, 9)
  const juneSlotUtc = Date.UTC(2026, 5, 15, 9)

  it('ends a daily UTC Slot at local day end', () => {
    expect(slotWindowEndMs(slotMidnightUtc, dailyUtc)).toBe(Date.UTC(2026, 2, 15, 23, 59, 59, 999))
    expect(slotWindowEndMs(sameDayNoonUtc, dailyUtc)).toBe(Date.UTC(2026, 2, 15, 23, 59, 59, 999))
  })

  it('ends an hourly Slot at nextSlotMs minus 1', () => {
    expect(slotWindowEndMs(slot9Utc, hourlyUtc, slot10Utc)).toBe(Date.UTC(2026, 2, 12, 9, 59, 59, 999))
  })

  it('ends a sub-daily Slot at local day end when nextSlotMs is omitted', () => {
    expect(slotWindowEndMs(slot9Utc, hourlyUtc)).toBe(Date.UTC(2026, 2, 12, 23, 59, 59, 999))
  })

  it('ends a weekly Slot window at local end of the ISO week', () => {
    expect(slotWindowEndMs(wednesdaySlotUtc, weeklyUtc)).toBe(Date.UTC(2026, 6, 26, 23, 59, 59, 999))
  })

  it('ends a monthly Slot window at local month end', () => {
    expect(slotWindowEndMs(slotMidnightUtc, monthlyUtc)).toBe(Date.UTC(2026, 2, 31, 23, 59, 59, 999))
  })

  it('ends a quarterly Slot window at local quarter end', () => {
    expect(slotWindowEndMs(februarySlotUtc, quarterlyUtc)).toBe(Date.UTC(2026, 2, 31, 23, 59, 59, 999))
    expect(slotWindowEndMs(februarySlotUtc, quarterlyNy)).toBe(Date.UTC(2026, 3, 1, 3, 59, 59, 999))
  })

  it('ends a yearly Slot window at local year end', () => {
    expect(slotWindowEndMs(juneSlotUtc, yearlyUtc)).toBe(Date.UTC(2026, 11, 31, 23, 59, 59, 999))
  })

  it('opens a daily Slot at local midnight in Recurrence timezone and falls back to UTC', () => {
    expect(slotWindowEndMs(sameDayNoonUtc, dailyNy)).toBe(Date.UTC(2026, 2, 16, 3, 59, 59, 999))
    expect(slotWindowEndMs(slotMidnightUtc, dailyEmptyTimezone)).toBe(Date.UTC(2026, 2, 15, 23, 59, 59, 999))
  })

  it('parses FREQ after an RRULE prefix', () => {
    expect(slotWindowEndMs(slotMidnightUtc, { rrule: 'RRULE:FREQ=DAILY', timezone: 'UTC' })).toBe(
      Date.UTC(2026, 2, 15, 23, 59, 59, 999),
    )
  })

  it('falls back to a daily window when the rrule is unparseable', () => {
    expect(slotWindowEndMs(slotMidnightUtc, { rrule: 'not-an-rrule', timezone: 'Europe/Paris' })).toBe(
      Date.UTC(2026, 2, 15, 22, 59, 59, 999),
    )
  })
})

describe('countSlotOutcomes', () => {
  it('counts completed, Missed Occurrence, and pending', () => {
    expect(
      countSlotOutcomes([
        { slot: mar14Utc, outcome: SLOT_OUTCOME.completed },
        { slot: mar15Utc, outcome: SLOT_OUTCOME.missed },
        { slot: mar16Utc, outcome: SLOT_OUTCOME.pending },
      ]),
    ).toEqual({ completed: 1, missed: 1, pending: 1 })
  })
})

describe('isFutureSlot', () => {
  const tracked = {
    status: TaskStatus.active,
    dueTime: slotMidnightUtc,
    tracking: { trackingIntervals: [{ startAt: mar14Utc }] },
    recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC' },
  }

  it('holds a tracked slot until its window starts', () => {
    expect(isFutureSlot(tracked, previousDayUtc)).toBe(true)
    expect(isFutureSlot(tracked, slotMidnightUtc)).toBe(false)
  })

  it('opens a day-level slot at the start of its day, ahead of its due time', () => {
    expect(isFutureSlot(assign({}, tracked, { dueTime: noonMar15Utc }), slotMidnightUtc)).toBe(false)
  })

  it.each([
    ['a Series with no tracking', assign({}, tracked, { tracking: undefined })],
    ['a paused Series', assign({}, tracked, { recurrence: assign({}, tracked.recurrence, { isActive: false }) })],
    ['a completed slot', assign({}, tracked, { status: TaskStatus.completed })],
    ['a plain Task', assign({}, tracked, { recurrence: undefined })],
    ['a slot with no due time', assign({}, tracked, { dueTime: undefined })],
  ])('leaves %s alone, as the server does', (_label, task) => {
    expect(isFutureSlot(task, previousDayUtc)).toBe(false)
  })
})
