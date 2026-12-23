import { describe, expect, it } from 'vitest'
import { endOfLocalDay, endOfLocalMonth, endOfLocalQuarter, endOfLocalWeek, endOfLocalYear } from '../period-ends'

describe('end of local period', () => {
  it('ends a UTC day at the last millisecond of that date', () => {
    expect(endOfLocalDay(Date.UTC(2026, 2, 15, 12), 'UTC')).toBe(Date.UTC(2026, 2, 15, 23, 59, 59, 999))
  })

  it('ends an ISO week on Sunday in UTC for a Wednesday instant', () => {
    expect(endOfLocalWeek(Date.UTC(2026, 6, 22, 19), 'UTC')).toBe(Date.UTC(2026, 6, 26, 23, 59, 59, 999))
  })

  it('ends a UTC month at the last millisecond of that month', () => {
    expect(endOfLocalMonth(Date.UTC(2026, 2, 15, 9), 'UTC')).toBe(Date.UTC(2026, 2, 31, 23, 59, 59, 999))
  })

  it('ends a UTC quarter at the last millisecond of the quarter', () => {
    expect(endOfLocalQuarter(Date.UTC(2026, 1, 10, 9), 'UTC')).toBe(Date.UTC(2026, 2, 31, 23, 59, 59, 999))
  })

  it('ends a UTC year at the last millisecond of that year', () => {
    expect(endOfLocalYear(Date.UTC(2026, 5, 15, 9), 'UTC')).toBe(Date.UTC(2026, 11, 31, 23, 59, 59, 999))
  })
})
