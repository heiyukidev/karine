import { describe, expect, it } from 'vitest'
import {
  migrateLegacyExceptionDatesForConfig,
  assertActiveRecurrenceHasDueTime,
  shouldAssertActiveRecurrenceHasDueTimeOnUpdate,
  isSlotSuppressedForRecurrence,
  getNextOccurrenceTime,
} from './recurrence'
import { materializedOccurrenceSlot, trackingFromDoc, trackingWritePatch } from './taskDoc'

describe('materializedOccurrenceSlot', () => {
  it('maps Convex _id onto domain Task id so an active Series root has no Slot', () => {
    expect(
      materializedOccurrenceSlot({
        _id: 'root',
        status: 'active',
        ownerId: 'u',
        teamId: 't',
        dueTime: 500,
        recurrence: { rootTaskId: 'root', rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
      }),
    ).toBeUndefined()
  })
})

describe('migrateLegacyExceptionDatesForConfig', () => {
  it('delegates to package migration for a template due anchor', () => {
    const tz = 'UTC'
    const dayMs = Date.UTC(2025, 0, 15, 0, 0, 0)
    const templateDue = Date.UTC(2025, 0, 14, 12, 0, 0)
    const out = migrateLegacyExceptionDatesForConfig(
      {
        rrule: 'FREQ=DAILY',
        timezone: tz,
        isActive: true,
        exceptionDates: [dayMs],
      },
      templateDue,
    )
    expect(out.exceptionOccurrences).toContain(Date.UTC(2025, 0, 15, 12, 0, 0))
    expect(out.exceptionDates ?? []).toEqual([])
  })
})

describe('leftover Exception Dates', () => {
  const tz = 'Europe/Paris'
  const templateDue = Date.UTC(2025, 0, 14, 8, 0, 0)
  const skippedSlot = Date.UTC(2025, 0, 15, 8, 0, 0)
  // Any instant on Jan 15 in Paris names that whole local day.
  const skippedDay = Date.UTC(2025, 0, 15, 20, 30, 0)
  const recurrence = { rrule: 'FREQ=DAILY', timezone: tz, isActive: true, exceptionDates: [skippedDay] }

  it('suppress the Slot on their local day until the prod migration promotes them', () => {
    expect(isSlotSuppressedForRecurrence(recurrence, skippedSlot)).toBe(true)
    expect(isSlotSuppressedForRecurrence(recurrence, Date.UTC(2025, 0, 16, 8, 0, 0))).toBe(false)
  })

  it('are skipped by the next occurrence', () => {
    expect(
      getNextOccurrenceTime({ dueTime: templateDue, recurrence, afterTime: templateDue, completedDueTimes: new Set() }),
    ).toBe(Date.UTC(2025, 0, 16, 8, 0, 0))
  })

  it('leave Exception Occurrences in charge when absent', () => {
    const plain = { rrule: 'FREQ=DAILY', timezone: tz, isActive: true, exceptionOccurrences: [skippedSlot] }
    expect(isSlotSuppressedForRecurrence(plain, skippedSlot)).toBe(true)
    expect(
      getNextOccurrenceTime({
        dueTime: templateDue,
        recurrence: plain,
        afterTime: templateDue,
        completedDueTimes: new Set(),
      }),
    ).toBe(Date.UTC(2025, 0, 16, 8, 0, 0))
  })
})

describe('assertActiveRecurrenceHasDueTime', () => {
  it('rejects active recurrence without dueTime', () => {
    expect(() =>
      assertActiveRecurrenceHasDueTime({ rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true }, undefined),
    ).toThrow('recurrence requires a dueTime')
  })

  it('allows paused recurrence without dueTime', () => {
    expect(() =>
      assertActiveRecurrenceHasDueTime({ rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false }, undefined),
    ).not.toThrow()
  })

  it('allows active recurrence with dueTime', () => {
    expect(() =>
      assertActiveRecurrenceHasDueTime({ rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true }, 1_700_000_000_000),
    ).not.toThrow()
  })
})

describe('shouldAssertActiveRecurrenceHasDueTimeOnUpdate', () => {
  it('is false for partial updates that omit recurrence and dueTime', () => {
    expect(shouldAssertActiveRecurrenceHasDueTimeOnUpdate({ title: 'x' } as never)).toBe(false)
  })

  it('is true when recurrence or dueTime is included in the patch', () => {
    expect(shouldAssertActiveRecurrenceHasDueTimeOnUpdate({ recurrence: null })).toBe(true)
    expect(shouldAssertActiveRecurrenceHasDueTimeOnUpdate({ dueTime: null })).toBe(true)
    expect(shouldAssertActiveRecurrenceHasDueTimeOnUpdate({ dueTime: 1 })).toBe(true)
  })
})

describe('trackingFromDoc', () => {
  it('reads leftover nest habit when top-level tracking is absent', () => {
    expect(trackingFromDoc({ habit: { trackingStartAt: 1000 } })).toEqual({
      trackingIntervals: [{ startAt: 1000 }],
    })
  })

  it('prefers top-level tracking over leftover nest habit', () => {
    expect(
      trackingFromDoc({
        tracking: { trackingIntervals: [{ startAt: 2000 }] },
        habit: { trackingStartAt: 1000 },
      }),
    ).toEqual({ trackingIntervals: [{ startAt: 2000 }] })
  })
})

describe('trackingWritePatch', () => {
  it('writes tracking Intervals without touching the leftover nest habit key', () => {
    const patch = trackingWritePatch({ trackingIntervals: [{ startAt: 1000 }] })
    expect(patch).toEqual({
      tracking: { trackingIntervals: [{ startAt: 1000 }] },
    })
    expect(patch).not.toHaveProperty('habit')
  })

  it('omits tracking when leftover persistence has neither intervals nor Tracking Start', () => {
    const patch = trackingWritePatch({})
    expect(patch).toEqual({ tracking: undefined })
    expect(patch).not.toHaveProperty('habit')
  })
})
