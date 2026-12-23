import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { missedHabitTargetLabel } from '../habits-chrome'

const TZ = 'America/Los_Angeles'

const local = (year: number, month: number, day: number, hour = 0) =>
  DateTime.fromObject({ year, month, day, hour }, { zone: TZ })

/** Monday 2026-10-26, 10:00 in Los Angeles. */
const NOW = local(2026, 10, 26, 10).toMillis()

const card = (rrule: string, start: DateTime, end: DateTime, count: number, target: number) => ({
  rrule,
  timezone: TZ,
  count,
  target,
  periodStartMs: start.toMillis(),
  periodEndMs: end.toMillis() - 1,
})

describe('Missed Habit target label', () => {
  it('names yesterday for a daily Habit', () => {
    const day = card('FREQ=DAILY;INTERVAL=1', local(2026, 10, 25), local(2026, 10, 26), 1, 3)
    expect(missedHabitTargetLabel(day, NOW)).toBe('1 of 3 yesterday')
  })

  it('names the week by its Monday for a weekly Habit', () => {
    const week = card('FREQ=WEEKLY;INTERVAL=1', local(2026, 10, 19), local(2026, 10, 26), 1, 3)
    expect(missedHabitTargetLabel(week, NOW)).toBe('1 of 3 in the week of 19 Oct')
  })

  it('names the month for a monthly Habit', () => {
    const month = card('FREQ=MONTHLY;INTERVAL=1', local(2026, 9, 1), local(2026, 10, 1), 1, 4)
    expect(missedHabitTargetLabel(month, NOW)).toBe('1 of 4 in September')
  })

  it('names the first and last month for a quarterly Habit', () => {
    const quarter = card('FREQ=MONTHLY;INTERVAL=3', local(2026, 7, 1), local(2026, 10, 1), 1, 2)
    expect(missedHabitTargetLabel(quarter, NOW)).toBe('1 of 2 in Jul–Sep')
  })

  it('names the year for a yearly Habit', () => {
    const year = card('FREQ=YEARLY;INTERVAL=1', local(2025, 1, 1), local(2026, 1, 1), 1, 12)
    expect(missedHabitTargetLabel(year, NOW)).toBe('1 of 12 in 2025')
  })

  it("reads the period in the Habit's timezone, not the viewer's", () => {
    const day = card('FREQ=DAILY;INTERVAL=1', local(2026, 10, 25), local(2026, 10, 26), 0, 1)
    // 2026-10-26 06:00 UTC is still the 25th in Los Angeles, so the 25th is today there, not yesterday.
    const earlyUtc = DateTime.fromObject({ year: 2026, month: 10, day: 26, hour: 6 }, { zone: 'UTC' }).toMillis()
    expect(missedHabitTargetLabel(day, earlyUtc)).toBe('0 of 1 on Sun 25 Oct')
    expect(missedHabitTargetLabel(day, NOW)).toBe('0 of 1 yesterday')
  })

  it('names the first and last day for any other period', () => {
    const fortnight = card('FREQ=WEEKLY;INTERVAL=2', local(2026, 10, 12), local(2026, 10, 26), 2, 6)
    expect(missedHabitTargetLabel(fortnight, NOW)).toBe('2 of 6 in 12–25 Oct')
  })
})
