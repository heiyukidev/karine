import { find, get, map, split, startsWith, toNumber, toUpper, trim } from 'lodash'

export const RRULE_FREQ = {
  yearly: 'yearly',
  monthly: 'monthly',
  weekly: 'weekly',
  daily: 'daily',
  hourly: 'hourly',
  minutely: 'minutely',
  secondly: 'secondly',
} as const

export type RruleFreq = (typeof RRULE_FREQ)[keyof typeof RRULE_FREQ]

export type RruleFrequency = {
  freq: RruleFreq
  interval: number
}

const FREQ_BY_RRULE_TOKEN: Record<string, RruleFreq> = {
  YEARLY: RRULE_FREQ.yearly,
  MONTHLY: RRULE_FREQ.monthly,
  WEEKLY: RRULE_FREQ.weekly,
  DAILY: RRULE_FREQ.daily,
  HOURLY: RRULE_FREQ.hourly,
  MINUTELY: RRULE_FREQ.minutely,
  SECONDLY: RRULE_FREQ.secondly,
}

const DEFAULT_INTERVAL = 1

export function parseRruleFrequency(rrule: string): RruleFrequency | undefined {
  const trimmed = trim(rrule)
  const body = startsWith(toUpper(trimmed), 'RRULE:') ? trimmed.slice('RRULE:'.length) : trimmed
  const parts = map(split(body, ';'), trim)
  const freqPart = find(parts, (part) => startsWith(toUpper(part), 'FREQ='))
  const intervalPart = find(parts, (part) => startsWith(toUpper(part), 'INTERVAL='))
  const freqToken = freqPart ? toUpper(freqPart.slice('FREQ='.length)) : undefined
  const freq = freqToken ? get(FREQ_BY_RRULE_TOKEN, freqToken) : undefined
  if (!freq) return undefined
  const intervalRaw = intervalPart ? toNumber(intervalPart.slice('INTERVAL='.length)) : DEFAULT_INTERVAL
  const interval = Number.isFinite(intervalRaw) && intervalRaw > 0 ? intervalRaw : DEFAULT_INTERVAL
  return { freq, interval }
}
