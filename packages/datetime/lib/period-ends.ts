import { DateTime } from 'luxon'

export function endOfLocalDay(ms: number, timezone: string): number {
  return DateTime.fromMillis(ms, { zone: timezone }).endOf('day').toMillis()
}

export function endOfLocalWeek(ms: number, timezone: string): number {
  return DateTime.fromMillis(ms, { zone: timezone }).endOf('week').toMillis()
}

export function endOfLocalMonth(ms: number, timezone: string): number {
  return DateTime.fromMillis(ms, { zone: timezone }).endOf('month').toMillis()
}

export function endOfLocalQuarter(ms: number, timezone: string): number {
  const dt = DateTime.fromMillis(ms, { zone: timezone })
  const quarterEndMonth = Math.ceil(dt.month / 3) * 3
  return dt.set({ month: quarterEndMonth }).endOf('month').toMillis()
}

export function endOfLocalYear(ms: number, timezone: string): number {
  return DateTime.fromMillis(ms, { zone: timezone }).endOf('year').toMillis()
}
