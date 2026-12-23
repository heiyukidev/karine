import { find, get, some } from 'lodash'
import { describe, expect, it } from 'vitest'
import {
  SERIES_ADVANCE,
  SERIES_KIND,
  SERIES_SLOT_WRITE,
  attachTracking,
  classifySeriesSlotWrite,
  hasExceptionOccurrence,
  occurrenceId,
  occurrenceMutationArgs,
  occurrenceRef,
  occurrenceWriteArgs,
  seriesState,
  slotTimeline,
} from '../series'

describe('occurrenceRef', () => {
  it('parses a virtual occurrence id into OccurrenceRef', () => {
    expect(occurrenceRef('root::1700000000000')).toEqual({
      kind: 'virtual',
      seriesRootId: 'root',
      slot: 1_700_000_000_000,
    })
  })
})

describe('occurrenceId', () => {
  it('round-trips a virtual OccurrenceRef to root::slot', () => {
    const ref = occurrenceRef('root::1700000000000')
    expect(get(ref, 'kind')).toBe('virtual')
    if (ref?.kind !== 'virtual') {
      throw new Error('expected virtual OccurrenceRef')
    }
    expect(occurrenceId(ref)).toBe('root::1700000000000')
  })
})

describe('occurrenceWriteArgs', () => {
  it('maps a virtual OccurrenceRef to Series root plus slot', () => {
    const ref = occurrenceRef('root::1700000000000')
    expect(get(ref, 'kind')).toBe('virtual')
    if (!ref) {
      throw new Error('expected OccurrenceRef')
    }
    expect(occurrenceWriteArgs(ref)).toEqual({
      baseTaskId: 'root',
      slot: 1_700_000_000_000,
    })
  })

  it('maps a persisted Task id without a slot override', () => {
    expect(occurrenceWriteArgs('persistedOcc123')).toEqual({
      baseTaskId: 'persistedOcc123',
      slot: undefined,
    })
  })
})

describe('occurrenceMutationArgs', () => {
  it('maps a virtual occurrence id and extra fields to Convex mutation args', () => {
    expect(occurrenceMutationArgs('root::1700000000000', { title: 'x' })).toStrictEqual({
      taskId: 'root',
      occurrenceDueTime: 1_700_000_000_000,
      title: 'x',
    })
  })
})

describe('series barrel', () => {
  it('classifies a Karine-owned Recurrence on Series as karine-active with recurrenceOn', () => {
    const state = seriesState({
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
    })
    expect(get(state, 'kind')).toBe(SERIES_KIND.karineActive)
    expect(get(state, 'recurrenceOn')).toBe(true)
  })

  it('classifies this-and-following Update as Split with stay when Recurrence is on', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'update',
        thisAndFollowing: true,
        head: {
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
          dueTime: 1_700_000_000_000,
        },
        slotMs: 1_700_000_000_000,
      }),
    ).toEqual({ slotAction: SERIES_SLOT_WRITE.split, seriesAdvance: SERIES_ADVANCE.stay })
  })

  it('keeps a daily UTC Slot pending while the local day window is open', () => {
    const slotMidnightUtc = Date.UTC(2026, 2, 15)
    const sameDayNoonUtc = Date.UTC(2026, 2, 15, 12)
    const timeline = slotTimeline({
      scheduledTimes: [slotMidnightUtc],
      nowMs: sameDayNoonUtc,
      head: {
        recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
        tracking: { trackingIntervals: [{ startAt: slotMidnightUtc }] },
      },
    })
    expect(get(timeline, 'slots')).toEqual([{ slot: slotMidnightUtc, outcome: 'pending' }])
  })

  it('opens a Tracking Interval at attachAt when Recurrence is on and tracking is empty', () => {
    const attachAt = 4_000
    const attached = attachTracking(null, attachAt, true)
    expect(some(get(attached, 'trackingIntervals'), (interval) => get(interval, 'startAt') === attachAt)).toBe(true)
    expect(find(get(attached, 'trackingIntervals'), { startAt: attachAt })).toEqual({ startAt: attachAt })
  })

  it('is true for a listed Exception Occurrence slot', () => {
    expect(hasExceptionOccurrence([1000, 2000], 1000)).toBe(true)
  })
})
