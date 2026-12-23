import { concat, find, get, map, some } from 'lodash'

export interface TrackingInterval {
  startAt: number
  endAt?: number
}

export interface TrackingConfig {
  trackingIntervals: TrackingInterval[]
}

export function normalizeTrackingIntervals(tracking?: TrackingConfig | null): TrackingInterval[] {
  const intervals = get(tracking, 'trackingIntervals')
  if (intervals?.length) return intervals
  return []
}

export function hasTracking(tracking?: TrackingConfig | null): boolean {
  return normalizeTrackingIntervals(tracking).length > 0
}

export function isSlotInTrackingIntervals(slotMs: number, intervals: TrackingInterval[]): boolean {
  return some(
    intervals,
    (interval) => slotMs >= interval.startAt && (interval.endAt === undefined || slotMs < interval.endAt),
  )
}

function trackingConfigFromIntervals(intervals: TrackingInterval[]): TrackingConfig {
  return { trackingIntervals: intervals }
}

export function closeOpenTrackingInterval(tracking: TrackingConfig | null | undefined, endAt: number): TrackingConfig {
  const intervals = normalizeTrackingIntervals(tracking)
  if (!some(intervals, (interval) => interval.endAt === undefined)) {
    return trackingConfigFromIntervals(intervals)
  }
  return trackingConfigFromIntervals(
    map(intervals, (interval) => (interval.endAt === undefined ? { startAt: interval.startAt, endAt } : interval)),
  )
}

export function openTrackingInterval(tracking: TrackingConfig | null | undefined, startAt: number): TrackingConfig {
  if (!tracking) return trackingConfigFromIntervals([{ startAt }])
  const closed = closeOpenTrackingInterval(tracking, startAt)
  return trackingConfigFromIntervals(concat(normalizeTrackingIntervals(closed), [{ startAt }]))
}

export function openIntervalStartAt(tracking: TrackingConfig | null | undefined): number | undefined {
  const intervals = normalizeTrackingIntervals(tracking)
  const openInterval = find(intervals, (interval) => interval.endAt === undefined)
  return openInterval?.startAt ?? intervals[intervals.length - 1]?.startAt
}

export function attachTracking(
  tracking: TrackingConfig | null | undefined,
  attachAt: number,
  recurrenceOn: boolean,
): TrackingConfig {
  if (recurrenceOn && hasTracking(tracking)) {
    return trackingConfigFromIntervals(normalizeTrackingIntervals(tracking))
  }
  return openTrackingInterval(tracking ?? null, attachAt)
}
