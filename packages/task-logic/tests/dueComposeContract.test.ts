import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { parseCaptureTitle } from '../capture'
import { parseDueScheduleQuery } from '../composer'

const TIMEZONE = 'Europe/Paris'
const NOW = DateTime.fromObject({ year: 2026, month: 9, day: 4, hour: 14, minute: 0, second: 0 }, { zone: TIMEZONE })
const CLOCK = { nowMs: NOW.toMillis(), timezone: TIMEZONE }
const OPTS = { now: CLOCK.nowMs, timezone: TIMEZONE }

/** Friday 2026-09-04 20:00 Europe/Paris — tonight and `today at 8pm`. */
const FRIDAY_20 = DateTime.fromObject(
  { year: 2026, month: 9, day: 4, hour: 20, minute: 0, second: 0 },
  { zone: TIMEZONE },
).toMillis()

function midnight(year: number, month: number, day: number): number {
  return DateTime.fromObject({ year, month, day }, { zone: TIMEZONE }).startOf('day').toMillis()
}

function dueDay(ms: number): number {
  return DateTime.fromMillis(ms, { zone: TIMEZONE }).startOf('day').toMillis()
}

function atHour(dayStartMs: number, hour: number, minute = 0): number {
  return DateTime.fromMillis(dayStartMs, { zone: TIMEZONE }).set({ hour, minute }).toMillis()
}

describe('due compose contract — core phrases', () => {
  it.each(['today', 'tomorrow', 'today at 8pm', 'next week'] as const)(
    '%s: Capture NLP due day matches overlay parse due day',
    (phrase) => {
      const captured = parseCaptureTitle(phrase, [], OPTS)
      const overlay = parseDueScheduleQuery({ query: phrase, clock: CLOCK })
      expect(captured.dueTimeMs).toBeTypeOf('number')
      expect(overlay?.dueTimeMs).toBeTypeOf('number')
      expect(dueDay(captured.dueTimeMs!)).toBe(dueDay(overlay!.dueTimeMs!))
    },
  )

  it('today at 8pm is Friday 20:00 Europe/Paris', () => {
    expect(parseDueScheduleQuery({ query: 'today at 8pm', clock: CLOCK })?.dueTimeMs).toBe(FRIDAY_20)
  })
})

describe('due compose contract — overlay extras stay out of Capture NLP', () => {
  it.each(['this weekend', 'tonight', '4pm', 'no date'] as const)('%s does not set Capture NLP dueTimeMs', (phrase) => {
    expect(parseCaptureTitle(phrase, [], OPTS).dueTimeMs).toBeUndefined()
  })

  it.each(['this weekend', 'tonight', '4pm', 'no date'] as const)('%s parses on the overlay', (phrase) => {
    expect(parseDueScheduleQuery({ query: phrase, clock: CLOCK })).not.toBeNull()
  })

  it('tonight is today at 20:00 Europe/Paris', () => {
    expect(parseDueScheduleQuery({ query: 'tonight', clock: CLOCK })?.dueTimeMs).toBe(FRIDAY_20)
  })

  it('this weekend is Saturday midnight; 4pm is today 16:00; no date clears', () => {
    expect(parseDueScheduleQuery({ query: 'this weekend', clock: CLOCK })?.dueTimeMs).toBe(midnight(2026, 9, 5))
    expect(parseDueScheduleQuery({ query: '4pm', clock: CLOCK })?.dueTimeMs).toBe(atHour(midnight(2026, 9, 4), 16))
    expect(parseDueScheduleQuery({ query: 'no date', clock: CLOCK })?.dueTimeMs).toBeNull()
  })
})
