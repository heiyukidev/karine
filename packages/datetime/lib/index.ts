import { get } from 'lodash'
import { DateTime } from 'luxon'

export const getUserTimezone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return 'UTC'
  }
}

export function startOfLocalDay(ms: number, timezone: string): number {
  return DateTime.fromMillis(ms, { zone: timezone }).startOf('day').toMillis()
}

export function addLocalDays(ms: number, days: number, timezone: string): number {
  return DateTime.fromMillis(ms, { zone: timezone }).plus({ days }).startOf('day').toMillis()
}

export function isSameLocalDay(aMs: number, bMs: number, timezone: string): boolean {
  return startOfLocalDay(aMs, timezone) === startOfLocalDay(bMs, timezone)
}

export function atLocalTime(
  ms: number,
  timezone: string,
  wall: { hour: number; minute?: number; second?: number; millisecond?: number },
): number {
  return DateTime.fromMillis(ms, { zone: timezone })
    .set({
      hour: wall.hour,
      minute: get(wall, 'minute', 0),
      second: get(wall, 'second', 0),
      millisecond: get(wall, 'millisecond', 0),
    })
    .toMillis()
}

export function localMonthBounds(ms: number, timezone: string): { monthStart: number; monthEnd: number } {
  const month = DateTime.fromMillis(ms, { zone: timezone })
  return {
    monthStart: month.startOf('month').toMillis(),
    monthEnd: month.endOf('month').plus({ days: 1 }).startOf('day').toMillis(),
  }
}

/** The start of a calendar date `YYYY-MM-DD` in a timezone: how a day-level due time is stored. Null when invalid. */
export function startOfLocalDate(isoDate: string, timezone: string): number | null {
  const dt = DateTime.fromISO(isoDate, { zone: timezone }).startOf('day')
  return dt.isValid ? dt.toMillis() : null
}

/** A moment on a timezone's wall clock: its date `YYYY-MM-DD` and its time `HH:mm`. */
export function wallClock(ms: number, timezone: string): { date: string; time: string } {
  const dt = DateTime.fromMillis(ms, { zone: timezone })
  return { date: dt.toFormat('yyyy-MM-dd'), time: dt.toFormat('HH:mm') }
}
