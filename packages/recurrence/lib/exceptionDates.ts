import { startOfLocalDay } from '@karine/datetime'
import { normalizeExceptionOccurrences } from '@karine/types/series'
import { compact, concat, filter, map, uniq } from 'lodash'

/** Leftover Exception Dates helpers. Live generation uses Exception Occurrences. */

export function normalizeExceptions(exceptionDates: number[], timezone: string): number[] {
  return uniq(
    compact(map(exceptionDates, (value) => (Number.isFinite(value) ? startOfLocalDay(value, timezone) : null))),
  )
}

export const hasExceptionWithNormalizedDays = (
  normalizedExceptionDays: Set<number>,
  timestamp: number,
  timezone: string,
): boolean => normalizedExceptionDays.has(startOfLocalDay(timestamp, timezone))

export function hasException(exceptionDates: number[], timestamp: number, timezone: string): boolean {
  return hasExceptionWithNormalizedDays(new Set(normalizeExceptions(exceptionDates, timezone)), timestamp, timezone)
}

export function addException(exceptionDates: number[], timestamp: number, timezone: string): number[] {
  return uniq(concat(normalizeExceptions(exceptionDates, timezone), [startOfLocalDay(timestamp, timezone)]))
}

export function removeException(exceptionDates: number[], timestamp: number, timezone: string): number[] {
  const day = startOfLocalDay(timestamp, timezone)
  return filter(normalizeExceptions(exceptionDates, timezone), (value) => value !== day)
}

export function filterExceptions(
  occurrences: number[],
  exceptionDates: number[],
  timezone: string,
  exceptionOccurrences?: number[],
): number[] {
  const occSet = new Set(normalizeExceptionOccurrences(exceptionOccurrences ?? []))
  const normalizedExceptionDays = new Set(normalizeExceptions(exceptionDates, timezone))
  return filter(occurrences, (occMs) => {
    if (occSet.has(occMs)) return false
    return !hasExceptionWithNormalizedDays(normalizedExceptionDays, occMs, timezone)
  })
}
