import { get } from 'lodash'
import { describe, expect, it } from 'vitest'
import { addLocalDays, atLocalTime, getUserTimezone, isSameLocalDay, localMonthBounds, startOfLocalDay } from '../index'
import * as datetime from '../index'

const UTC_NOON_MS = 1749988800000
const UTC_TODAY_START_MS = 1749945600000
const UTC_TOMORROW_START_MS = 1750032000000
const UTC_DAY_AFTER_START_MS = 1750118400000
const UTC_NEXT7_END_MS = 1750636800000
const NY_TODAY_START_MS = 1749960000000
const NY_TOMORROW_START_MS = 1750046400000
const NY_DAY_AFTER_START_MS = 1750132800000
const NY_NEXT7_END_MS = 1750651200000
const UTC_ONE_AM_MS = 1749949200000
const NY_PREVIOUS_MIDNIGHT_MS = 1749873600000
const NY_ONE_MS_BEFORE_TODAY_MS = 1749959999999
const NY_DST_SPRING_START_MS = Date.UTC(2026, 2, 8, 5)
const NY_DST_SPRING_NEXT_MS = Date.UTC(2026, 2, 9, 4)
const UTC_NINE_AM_MS = Date.UTC(2025, 5, 15, 9)
const NY_NINE_AM_MS = Date.UTC(2025, 5, 15, 13)
const UTC_NINE_THIRTY_MS = Date.UTC(2025, 5, 15, 9, 30, 15, 250)
const UTC_TOMORROW_NINE_AM_MS = Date.UTC(2025, 5, 16, 9)
const NY_TOMORROW_NINE_AM_MS = Date.UTC(2025, 5, 16, 13)
const NY_DST_SPRING_NINE_AM_MS = Date.UTC(2026, 2, 8, 13)
const UTC_MARCH_2026_NOON_MS = Date.UTC(2026, 2, 15, 12)
const UTC_MARCH_2026_START_MS = Date.UTC(2026, 2, 1)
const UTC_APRIL_2026_START_MS = Date.UTC(2026, 3, 1)
const NY_MARCH_2026_START_MS = Date.UTC(2026, 2, 1, 5)
const NY_APRIL_2026_START_MS = Date.UTC(2026, 3, 1, 4)

describe('public seam', () => {
  it('exports Local calendar-day helpers from the package root', () => {
    expect(typeof getUserTimezone).toBe('function')
    expect(typeof startOfLocalDay).toBe('function')
    expect(typeof addLocalDays).toBe('function')
    expect(typeof atLocalTime).toBe('function')
    expect(typeof isSameLocalDay).toBe('function')
    expect(typeof localMonthBounds).toBe('function')
  })

  it('keeps period-ends off the package root', () => {
    expect(get(datetime, 'endOfLocalDay')).toBeUndefined()
    expect(get(datetime, 'endOfLocalWeek')).toBeUndefined()
    expect(get(datetime, 'endOfLocalMonth')).toBeUndefined()
    expect(get(datetime, 'endOfLocalQuarter')).toBeUndefined()
    expect(get(datetime, 'endOfLocalYear')).toBeUndefined()
  })
})

describe('startOfLocalDay', () => {
  it('returns UTC midnight for a fixed UTC noon instant', () => {
    expect(startOfLocalDay(UTC_NOON_MS, 'UTC')).toBe(UTC_TODAY_START_MS)
  })

  it('shifts start-of-day for America/New_York at the same instant', () => {
    expect(startOfLocalDay(UTC_NOON_MS, 'America/New_York')).toBe(NY_TODAY_START_MS)
    expect(startOfLocalDay(UTC_NOON_MS, 'America/New_York')).not.toBe(startOfLocalDay(UTC_NOON_MS, 'UTC'))
  })
})

describe('addLocalDays', () => {
  it('adds one local day from a UTC noon instant', () => {
    expect(addLocalDays(UTC_NOON_MS, 1, 'UTC')).toBe(UTC_TOMORROW_START_MS)
  })

  it('adds two and eight local days matching list-filter bounds', () => {
    expect(addLocalDays(UTC_NOON_MS, 2, 'UTC')).toBe(UTC_DAY_AFTER_START_MS)
    expect(addLocalDays(UTC_NOON_MS, 8, 'UTC')).toBe(UTC_NEXT7_END_MS)
    expect(addLocalDays(UTC_NOON_MS, 1, 'America/New_York')).toBe(NY_TOMORROW_START_MS)
    expect(addLocalDays(UTC_NOON_MS, 2, 'America/New_York')).toBe(NY_DAY_AFTER_START_MS)
    expect(addLocalDays(UTC_NOON_MS, 8, 'America/New_York')).toBe(NY_NEXT7_END_MS)
  })

  it('crosses a New York day boundary from one millisecond before midnight', () => {
    expect(startOfLocalDay(NY_ONE_MS_BEFORE_TODAY_MS, 'America/New_York')).toBe(NY_PREVIOUS_MIDNIGHT_MS)
    expect(addLocalDays(NY_ONE_MS_BEFORE_TODAY_MS, 1, 'America/New_York')).toBe(NY_TODAY_START_MS)
  })

  it('lands on the next local midnight across a spring-forward DST day', () => {
    expect(startOfLocalDay(NY_DST_SPRING_START_MS, 'America/New_York')).toBe(NY_DST_SPRING_START_MS)
    expect(addLocalDays(NY_DST_SPRING_START_MS, 1, 'America/New_York')).toBe(NY_DST_SPRING_NEXT_MS)
  })
})

describe('atLocalTime', () => {
  it('lands on 09:00 UTC for a known UTC noon instant', () => {
    expect(atLocalTime(UTC_NOON_MS, 'UTC', { hour: 9 })).toBe(UTC_NINE_AM_MS)
  })

  it('lands on a different instant at 09:00 in America/New_York', () => {
    expect(atLocalTime(UTC_NOON_MS, 'America/New_York', { hour: 9 })).toBe(NY_NINE_AM_MS)
    expect(atLocalTime(UTC_NOON_MS, 'America/New_York', { hour: 9 })).not.toBe(
      atLocalTime(UTC_NOON_MS, 'UTC', { hour: 9 }),
    )
  })

  it('defaults omitted wall minute, second, and millisecond to zero', () => {
    expect(atLocalTime(UTC_NOON_MS, 'UTC', { hour: 9 })).toBe(UTC_NINE_AM_MS)
    expect(atLocalTime(UTC_NOON_MS, 'UTC', { hour: 9, minute: 30, second: 15, millisecond: 250 })).toBe(
      UTC_NINE_THIRTY_MS,
    )
  })

  it('combines with addLocalDays for 09:00 tomorrow', () => {
    expect(atLocalTime(addLocalDays(UTC_NOON_MS, 1, 'UTC'), 'UTC', { hour: 9 })).toBe(UTC_TOMORROW_NINE_AM_MS)
    expect(atLocalTime(addLocalDays(UTC_NOON_MS, 1, 'America/New_York'), 'America/New_York', { hour: 9 })).toBe(
      NY_TOMORROW_NINE_AM_MS,
    )
  })

  it('lands on 09:00 after spring-forward on the DST start day in America/New_York', () => {
    expect(atLocalTime(NY_DST_SPRING_START_MS, 'America/New_York', { hour: 9 })).toBe(NY_DST_SPRING_NINE_AM_MS)
  })
})

describe('isSameLocalDay', () => {
  it('is true for noon and midnight on the same UTC day', () => {
    expect(isSameLocalDay(UTC_NOON_MS, UTC_TODAY_START_MS, 'UTC')).toBe(true)
  })

  it('is false for today and tomorrow in UTC', () => {
    expect(isSameLocalDay(UTC_NOON_MS, UTC_TOMORROW_START_MS, 'UTC')).toBe(false)
  })

  it('disagrees for the same instant across UTC and America/New_York near midnight', () => {
    expect(isSameLocalDay(UTC_NOON_MS, UTC_ONE_AM_MS, 'UTC')).toBe(true)
    expect(isSameLocalDay(UTC_NOON_MS, UTC_ONE_AM_MS, 'America/New_York')).toBe(false)
  })
})

describe('localMonthBounds', () => {
  it('returns a half-open UTC March 2026 window', () => {
    const bounds = localMonthBounds(UTC_MARCH_2026_NOON_MS, 'UTC')
    expect(get(bounds, 'monthStart')).toBe(UTC_MARCH_2026_START_MS)
    expect(get(bounds, 'monthEnd')).toBe(UTC_APRIL_2026_START_MS)
  })

  it('shifts the same civil March 2026 window for America/New_York', () => {
    const bounds = localMonthBounds(UTC_MARCH_2026_NOON_MS, 'America/New_York')
    expect(get(bounds, 'monthStart')).toBe(NY_MARCH_2026_START_MS)
    expect(get(bounds, 'monthEnd')).toBe(NY_APRIL_2026_START_MS)
    expect(get(bounds, 'monthStart')).not.toBe(UTC_MARCH_2026_START_MS)
    expect(get(bounds, 'monthEnd')).not.toBe(UTC_APRIL_2026_START_MS)
  })

  it('lands on local midnights across the New York spring-forward in March 2026', () => {
    const bounds = localMonthBounds(NY_DST_SPRING_START_MS, 'America/New_York')
    expect(get(bounds, 'monthStart')).toBe(NY_MARCH_2026_START_MS)
    expect(get(bounds, 'monthEnd')).toBe(NY_APRIL_2026_START_MS)
    expect(startOfLocalDay(get(bounds, 'monthStart'), 'America/New_York')).toBe(NY_MARCH_2026_START_MS)
    expect(startOfLocalDay(get(bounds, 'monthEnd'), 'America/New_York')).toBe(NY_APRIL_2026_START_MS)
  })
})

describe('startOfLocalDate', () => {
  it('is the start of that calendar day in the timezone', async () => {
    const { startOfLocalDate } = await import('../index')
    expect(startOfLocalDate('2026-10-15', 'Europe/Paris')).toBe(Date.parse('2026-10-14T22:00:00Z'))
    expect(startOfLocalDate('2026-12-15', 'Europe/Paris')).toBe(Date.parse('2026-12-14T23:00:00Z'))
    expect(startOfLocalDate('not a date', 'Europe/Paris')).toBeNull()
  })
})

describe('wallClock', () => {
  it('reads a moment as its date and time on a timezone’s wall clock', () => {
    expect(datetime.wallClock(Date.UTC(2026, 10, 27, 23, 30), 'Europe/Paris')).toEqual({
      date: '2026-11-28',
      time: '00:30',
    })
    expect(datetime.wallClock(Date.UTC(2026, 10, 27, 23, 30), 'America/New_York')).toEqual({
      date: '2026-11-27',
      time: '18:30',
    })
  })
})
