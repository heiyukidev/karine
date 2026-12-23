import { concat, filter, get, includes, sortBy, uniq } from 'lodash'
import { ExternalTaskSourceKind } from './closedVocabulary'
import { hasTracking, type TrackingConfig } from './tracking'

export interface RecurrenceConfig {
  rrule: string
  timezone: string
  exceptionOccurrences?: number[]
  endAt?: number
  isActive: boolean
  previousTaskId?: string
  rootTaskId?: string
}

export type RecurrenceAttach = {
  rrule: string
  timezone: string
  isActive: true
}

export const SERIES_KIND = {
  none: 'none',
  karineActive: 'karine-active',
  karinePaused: 'karine-paused',
  googleOn: 'google-on',
  googleOff: 'google-off',
} as const

export type SeriesKind = (typeof SERIES_KIND)[keyof typeof SERIES_KIND]

type SeriesKindInput = {
  recurrence?: {
    rrule?: string
    isActive?: boolean
    endAt?: number
  }
  externalSource?: {
    kind?: string
  }
  tracking?: TrackingConfig | null
}

function seriesKind(task: SeriesKindInput): SeriesKind {
  if (!get(task, 'recurrence.rrule')) return SERIES_KIND.none
  const isGoogle = get(task, 'externalSource.kind') === ExternalTaskSourceKind.GoogleEvent
  const isOff = get(task, 'recurrence.isActive') === false
  if (isGoogle) return isOff ? SERIES_KIND.googleOff : SERIES_KIND.googleOn
  if (isOff) return SERIES_KIND.karinePaused
  return SERIES_KIND.karineActive
}

function seriesKarineOwned(task: SeriesKindInput): boolean {
  return includes([SERIES_KIND.karineActive, SERIES_KIND.karinePaused], seriesKind(task))
}

function seriesRecurrenceOn(task: SeriesKindInput, nowMs?: number): boolean {
  const kind = seriesKind(task)
  const endAt = get(task, 'recurrence.endAt')
  return (
    includes([SERIES_KIND.karineActive, SERIES_KIND.googleOn], kind) &&
    (nowMs === undefined || typeof endAt !== 'number' || nowMs <= endAt)
  )
}

export type SeriesState = {
  kind: SeriesKind
  karineOwned: boolean
  recurrenceOn: boolean
  countsMissedOccurrences: boolean
}

export function seriesState(task: SeriesKindInput, nowMs?: number): SeriesState {
  const kind = seriesKind(task)
  const recurrenceOn = seriesRecurrenceOn(task, nowMs)
  return {
    kind,
    karineOwned: seriesKarineOwned(task),
    recurrenceOn,
    countsMissedOccurrences: kind === SERIES_KIND.karineActive && recurrenceOn && hasTracking(get(task, 'tracking')),
  }
}

export function normalizeExceptionOccurrences(exceptionOccurrences: number[]): number[] {
  return sortBy(
    uniq(filter(exceptionOccurrences, (value) => typeof value === 'number' && Number.isFinite(value))),
    (t) => t,
  )
}

export function hasExceptionOccurrence(exceptionOccurrences: number[], timestamp: number): boolean {
  return new Set(exceptionOccurrences).has(timestamp)
}

export function addExceptionOccurrence(exceptionOccurrences: number[], timestamp: number): number[] {
  if (!Number.isFinite(timestamp)) {
    return normalizeExceptionOccurrences(exceptionOccurrences)
  }
  return normalizeExceptionOccurrences(concat(exceptionOccurrences, [timestamp]))
}

export function removeExceptionOccurrence(exceptionOccurrences: number[], timestamp: number): number[] {
  return filter(normalizeExceptionOccurrences(exceptionOccurrences), (value) => value !== timestamp)
}

export { parseRruleFrequency, RRULE_FREQ, type RruleFreq, type RruleFrequency } from './rruleFrequency'
