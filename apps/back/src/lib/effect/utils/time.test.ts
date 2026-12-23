import { describe, it, expect } from 'vitest'
import { DateTime } from 'luxon'
import { getEventTimeUnix } from './time'

describe('getEventTimeUnix', () => {
  it('returns millis for date-only all-day strings', () => {
    expect(getEventTimeUnix({ date: '2025-01-15' })).toBe(DateTime.fromISO('2025-01-15').toMillis())
  })

  it('returns millis for dateTime strings', () => {
    expect(
      getEventTimeUnix({
        dateTime: '2025-01-15T14:30:00.000Z',
        timeZone: 'UTC',
      }),
    ).toBe(DateTime.fromISO('2025-01-15T14:30:00.000Z').toMillis())
  })

  it('throws when neither date nor dateTime is usable', () => {
    expect(() => getEventTimeUnix({ timeZone: 'UTC' })).toThrow(/non-empty date or dateTime/)
    expect(() => getEventTimeUnix({ date: '' })).toThrow(/non-empty date or dateTime/)
  })

  it('throws for invalid ISO strings', () => {
    expect(() => getEventTimeUnix({ dateTime: 'not-a-date' })).toThrow(/not valid ISO/)
  })
})
