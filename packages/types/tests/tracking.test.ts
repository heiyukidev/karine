import { describe, expect, it } from 'vitest'
import { find, map, some } from 'lodash'
import {
  attachTracking,
  closeOpenTrackingInterval,
  hasTracking,
  isSlotInTrackingIntervals,
  normalizeTrackingIntervals,
  openIntervalStartAt,
  openTrackingInterval,
} from '../series'

describe('normalizeTrackingIntervals', () => {
  it('reads Tracking Interval list from Tracking Config', () => {
    expect(normalizeTrackingIntervals({ trackingIntervals: [{ startAt: 1000, endAt: 2000 }] })).toEqual([
      { startAt: 1000, endAt: 2000 },
    ])
  })

  it('does not treat leftover trackingStartAt as Tracking Config', () => {
    expect(normalizeTrackingIntervals({ trackingStartAt: 1000 } as never)).toEqual([])
  })

  it('returns an empty list for empty and undefined tracking', () => {
    expect(normalizeTrackingIntervals()).toEqual([])
    expect(normalizeTrackingIntervals(undefined)).toEqual([])
    expect(normalizeTrackingIntervals(null)).toEqual([])
  })
})

describe('closeOpenTrackingInterval', () => {
  it('Pause sets Tracking End on the open Tracking Interval', () => {
    const closed = closeOpenTrackingInterval({ trackingIntervals: [{ startAt: 1000 }] }, 2000)
    expect(closed).toEqual({
      trackingIntervals: [{ startAt: 1000, endAt: 2000 }],
    })
    expect(find(closed.trackingIntervals, (interval) => interval.endAt === undefined)).toBeUndefined()
  })

  it('Pause leaves already-closed Tracking Intervals unchanged', () => {
    const tracking = {
      trackingIntervals: [{ startAt: 1000, endAt: 2000 }],
    }
    expect(closeOpenTrackingInterval(tracking, 3000)).toEqual({
      trackingIntervals: [{ startAt: 1000, endAt: 2000 }],
    })
  })
})

describe('openTrackingInterval', () => {
  it('creates one open interval when tracking is null', () => {
    const opened = openTrackingInterval(null, 1000)
    expect(opened).toEqual({
      trackingIntervals: [{ startAt: 1000 }],
    })
    expect(some(opened.trackingIntervals, (interval) => interval.endAt === undefined)).toBe(true)
  })

  it('closes the open interval then appends a new one', () => {
    expect(openTrackingInterval({ trackingIntervals: [{ startAt: 1000 }] }, 2000)).toEqual({
      trackingIntervals: [{ startAt: 1000, endAt: 2000 }, { startAt: 2000 }],
    })
  })

  it('Re-enable closes the open Tracking Interval then opens a new one at reenabledAt', () => {
    expect(openTrackingInterval({ trackingIntervals: [{ startAt: 1000 }] }, 2000)).toEqual({
      trackingIntervals: [{ startAt: 1000, endAt: 2000 }, { startAt: 2000 }],
    })
  })

  it('Restore on an open Tracking Interval yields two intervals excluding the archive gap', () => {
    expect(openTrackingInterval({ trackingIntervals: [{ startAt: 1000 }] }, 2000)).toEqual({
      trackingIntervals: [{ startAt: 1000, endAt: 2000 }, { startAt: 2000 }],
    })
  })
})

describe('hasTracking', () => {
  it('is true when Tracking Config has intervals', () => {
    expect(hasTracking({ trackingIntervals: [{ startAt: 1000 }] })).toBe(true)
    expect(hasTracking({ trackingIntervals: [{ startAt: 1000, endAt: 2000 }] })).toBe(true)
  })

  it('is false when tracking is empty, null, or undefined', () => {
    expect(hasTracking({ trackingIntervals: [] })).toBe(false)
    expect(hasTracking(null)).toBe(false)
    expect(hasTracking(undefined)).toBe(false)
    expect(hasTracking()).toBe(false)
  })
})

describe('openIntervalStartAt', () => {
  it('returns the open Tracking Interval start', () => {
    expect(openIntervalStartAt({ trackingIntervals: [{ startAt: 1000 }] })).toBe(1000)
    expect(
      openIntervalStartAt({
        trackingIntervals: [{ startAt: 1000, endAt: 2000 }, { startAt: 2000 }],
      }),
    ).toBe(2000)
  })

  it('falls back to the last interval start when all are closed', () => {
    expect(
      openIntervalStartAt({
        trackingIntervals: [
          { startAt: 1000, endAt: 2000 },
          { startAt: 2000, endAt: 3000 },
        ],
      }),
    ).toBe(2000)
  })

  it('returns undefined for empty and undefined tracking', () => {
    expect(openIntervalStartAt(null)).toBeUndefined()
    expect(openIntervalStartAt(undefined)).toBeUndefined()
    expect(openIntervalStartAt({ trackingIntervals: [] })).toBeUndefined()
  })
})

describe('attachTracking', () => {
  it('keeps existing Tracking Intervals when Recurrence is on', () => {
    expect(
      attachTracking({ trackingIntervals: [{ startAt: 1000, endAt: 2000 }, { startAt: 2000 }] }, 3000, true),
    ).toEqual({
      trackingIntervals: [{ startAt: 1000, endAt: 2000 }, { startAt: 2000 }],
    })
  })

  it('opens a Tracking Interval at attachAt when Recurrence is off', () => {
    expect(
      map([null, { trackingIntervals: [{ startAt: 1000 }] }], (tracking) => attachTracking(tracking, 4000, false)),
    ).toEqual([
      { trackingIntervals: [{ startAt: 4000 }] },
      { trackingIntervals: [{ startAt: 1000, endAt: 4000 }, { startAt: 4000 }] },
    ])
  })

  it('opens a Tracking Interval at attachAt when Recurrence is on but tracking is null or undefined', () => {
    expect(map([undefined, null], (tracking) => attachTracking(tracking, 4000, true))).toEqual([
      { trackingIntervals: [{ startAt: 4000 }] },
      { trackingIntervals: [{ startAt: 4000 }] },
    ])
  })
})

describe('isSlotInTrackingIntervals', () => {
  it('is true for a Slot inside an open Tracking Interval', () => {
    expect(isSlotInTrackingIntervals(1500, [{ startAt: 1000 }])).toBe(true)
  })

  it('is true for a Slot inside a closed Tracking Interval', () => {
    expect(isSlotInTrackingIntervals(1500, [{ startAt: 1000, endAt: 2000 }])).toBe(true)
  })

  it('is false when Slot equals Tracking End', () => {
    expect(isSlotInTrackingIntervals(2000, [{ startAt: 1000, endAt: 2000 }])).toBe(false)
  })

  it('is true when Slot equals Tracking Start', () => {
    expect(
      map([{ startAt: 1000, endAt: 2000 }, { startAt: 1000 }], (interval) =>
        isSlotInTrackingIntervals(1000, [interval]),
      ),
    ).toEqual([true, true])
  })
})
