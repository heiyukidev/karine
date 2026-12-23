import { concat } from 'lodash'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HabitCheck, HabitSnapshot } from '../habit'
import {
  nextReminderFireAt,
  parseReminderSchedule,
  reminderFires,
  type ReminderCadence,
  type ReminderFireOwner,
} from '../reminder'

const TZ = 'Africa/Tunis'

const TUE_2026_03_03_08_00 = 1_772_521_200_000
const TUE_2026_03_03_08_01 = 1_772_521_260_000
const TUE_2026_03_03_10_00 = 1_772_528_400_000
const TUE_2026_03_03_18_00 = 1_772_557_200_000
const TUE_2026_03_03_21_00 = 1_772_568_000_000
const WED_2026_03_04_08_00 = 1_772_607_600_000
const MON_2026_03_09_08_00 = 1_773_039_600_000

const atEightEveryDay: ReminderCadence = {
  hour: 8,
  minute: 0,
  days: { kind: 'every_day' },
}

const atEightMondayAndWednesday: ReminderCadence = {
  hour: 8,
  minute: 0,
  days: { kind: 'weekdays', days: [1, 3] },
}

const check = (id: string, at: number, counts = true): HabitCheck => ({
  id,
  at,
  counts,
  source: { kind: 'done' },
})

const weeklyHabit = (checks: HabitCheck[] = [], phase: HabitSnapshot['phase'] = 'active'): HabitSnapshot => ({
  phase,
  period: { freq: 'weekly', interval: 1 },
  target: 2,
  checks,
})

const habitOwner = (habit: HabitSnapshot, periodTimezone = TZ): ReminderFireOwner => ({
  kind: 'habit',
  habit,
  periodTimezone,
})

const twoTuesdayChecks = [check('morning', TUE_2026_03_03_10_00), check('evening', TUE_2026_03_03_18_00)]

const threeTuesdayChecks = concat(twoTuesdayChecks, check('night', TUE_2026_03_03_21_00))

const oneCountingAfterUndo = [check('morning', TUE_2026_03_03_10_00), check('evening', TUE_2026_03_03_18_00, false)]

describe('reminderFires', () => {
  it('fires an active weekly habit at 08:00 Africa/Tunis when the week has no checks', () => {
    const owner = habitOwner(weeklyHabit())

    expect(reminderFires(atEightEveryDay, owner, TUE_2026_03_03_08_00, TZ)).toBe(true)
    expect(reminderFires(atEightEveryDay, owner, TUE_2026_03_03_08_00, TZ)).toBe(true)
  })

  it('stays quiet at 08:00 once two Tuesday checks meet the target, and a third check stays quiet', () => {
    expect(reminderFires(atEightEveryDay, habitOwner(weeklyHabit(twoTuesdayChecks)), TUE_2026_03_03_08_00, TZ)).toBe(
      false,
    )
    expect(reminderFires(atEightEveryDay, habitOwner(weeklyHabit(threeTuesdayChecks)), TUE_2026_03_03_08_00, TZ)).toBe(
      false,
    )
  })

  it('fires Wednesday 08:00 in the same ISO week after the latest Tuesday check is reversed', () => {
    expect(
      reminderFires(atEightEveryDay, habitOwner(weeklyHabit(oneCountingAfterUndo)), WED_2026_03_04_08_00, TZ),
    ).toBe(true)
  })

  it('stays quiet at that Wednesday 08:00 when the habit has ended or been archived', () => {
    expect(
      reminderFires(atEightEveryDay, habitOwner(weeklyHabit(oneCountingAfterUndo, 'ended')), WED_2026_03_04_08_00, TZ),
    ).toBe(false)
    expect(
      reminderFires(
        atEightEveryDay,
        habitOwner(weeklyHabit(oneCountingAfterUndo, 'archived')),
        WED_2026_03_04_08_00,
        TZ,
      ),
    ).toBe(false)
  })

  it('fires Monday 08:00 of the next ISO week while the previous Tuesday checks still count', () => {
    expect(reminderFires(atEightEveryDay, habitOwner(weeklyHabit(twoTuesdayChecks)), MON_2026_03_09_08_00, TZ)).toBe(
      true,
    )
  })

  it('matches Monday and Wednesday only, so Tuesday 08:00 is quiet and Wednesday 08:00 fires', () => {
    const owner = habitOwner(weeklyHabit())

    expect(reminderFires(atEightMondayAndWednesday, owner, TUE_2026_03_03_08_00, TZ)).toBe(false)
    expect(reminderFires(atEightMondayAndWednesday, owner, WED_2026_03_04_08_00, TZ)).toBe(true)
  })

  it('returns false at 08:01 when the cadence is 08:00', () => {
    expect(reminderFires(atEightEveryDay, habitOwner(weeklyHabit()), TUE_2026_03_03_08_01, TZ)).toBe(false)
  })

  it('fires an open task at 08:00 and stays quiet when that task is complete or archived', () => {
    expect(
      reminderFires(
        atEightEveryDay,
        { kind: 'task', task: { archived: false, complete: false } },
        TUE_2026_03_03_08_00,
        TZ,
      ),
    ).toBe(true)
    expect(
      reminderFires(
        atEightEveryDay,
        { kind: 'task', task: { archived: false, complete: true } },
        TUE_2026_03_03_08_00,
        TZ,
      ),
    ).toBe(false)
    expect(
      reminderFires(
        atEightEveryDay,
        { kind: 'task', task: { archived: true, complete: false } },
        TUE_2026_03_03_08_00,
        TZ,
      ),
    ).toBe(false)
  })

  it('returns false at 08:00 when the weekday list is empty', () => {
    const cadence: ReminderCadence = { hour: 8, minute: 0, days: { kind: 'weekdays', days: [] } }

    expect(reminderFires(cadence, habitOwner(weeklyHabit()), TUE_2026_03_03_08_00, TZ)).toBe(false)
  })
})

const NY = 'America/New_York'

const atHalfPastTwoEveryDay: ReminderCadence = { hour: 2, minute: 30, days: { kind: 'every_day' } }
const atHalfPastOneEveryDay: ReminderCadence = { hour: 1, minute: 30, days: { kind: 'every_day' } }

describe('reminderFires across the Habit and Reminder timezones', () => {
  const PARIS = 'Europe/Paris'
  const atEightPmEveryDay: ReminderCadence = { hour: 20, minute: 0, days: { kind: 'every_day' } }
  const SUN_2026_01_11_20_00_NEW_YORK = Date.UTC(2026, 0, 12, 1)
  const doneTwiceLastWeek = weeklyHabit([
    check('tue', Date.UTC(2026, 0, 6, 11)),
    check('wed', Date.UTC(2026, 0, 7, 11)),
  ])

  it('matches the clock in the Reminder timezone and counts the week in the Habit timezone', () => {
    expect(
      reminderFires(atEightPmEveryDay, habitOwner(doneTwiceLastWeek, PARIS), SUN_2026_01_11_20_00_NEW_YORK, NY),
    ).toBe(true)
    expect(reminderFires(atEightPmEveryDay, habitOwner(doneTwiceLastWeek, NY), SUN_2026_01_11_20_00_NEW_YORK, NY)).toBe(
      false,
    )
  })
})

describe('nextReminderFireAt', () => {
  it('8:00 Mon/Wed after Tue 08:00 is Wed 08:00', () => {
    expect(nextReminderFireAt(atEightMondayAndWednesday, TUE_2026_03_03_08_00, TZ)).toBe(WED_2026_03_04_08_00)
  })

  it('8:00 Mon/Wed exactly at Wed 08:00 is the next Monday 08:00', () => {
    expect(nextReminderFireAt(atEightMondayAndWednesday, WED_2026_03_04_08_00, TZ)).toBe(MON_2026_03_09_08_00)
  })

  it('8:00 every day just before Tue 08:00 is Tue 08:00, and after Tue 08:01 is Wed 08:00', () => {
    expect(nextReminderFireAt(atEightEveryDay, TUE_2026_03_03_08_00 - 1, TZ)).toBe(TUE_2026_03_03_08_00)
    expect(nextReminderFireAt(atEightEveryDay, TUE_2026_03_03_08_01, TZ)).toBe(WED_2026_03_04_08_00)
  })

  it('a 02:30 New York Reminder rings at 03:30 EDT on the spring-forward day, the instant luxon normalizes the skipped clock to', () => {
    const springForwardRing = Date.UTC(2026, 2, 8, 7, 30)

    expect(nextReminderFireAt(atHalfPastTwoEveryDay, Date.UTC(2026, 2, 7, 17, 0), NY)).toBe(springForwardRing)
    expect(nextReminderFireAt(atHalfPastTwoEveryDay, springForwardRing, NY)).toBe(Date.UTC(2026, 2, 9, 6, 30))
    expect(
      reminderFires(
        atHalfPastTwoEveryDay,
        { kind: 'task', task: { archived: false, complete: false } },
        springForwardRing,
        NY,
      ),
    ).toBe(true)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  // Luxon guesses an ambiguous wall time's offset from the clock, so pin the clock on both sides of the switch.
  it.each([Date.UTC(2026, 9, 1), Date.UTC(2026, 11, 1)])(
    'a 01:30 New York Reminder rings once on the fall-back day, at the first 01:30 (clock %i)',
    (clockMs) => {
      vi.useFakeTimers({ now: clockMs })
      const firstHalfPastOne = Date.UTC(2026, 10, 1, 5, 30)
      const repeatedHalfPastOne = Date.UTC(2026, 10, 1, 6, 30)
      const openTask = { kind: 'task' as const, task: { archived: false, complete: false } }

      expect(nextReminderFireAt(atHalfPastOneEveryDay, Date.UTC(2026, 9, 31, 16, 0), NY)).toBe(firstHalfPastOne)
      expect(nextReminderFireAt(atHalfPastOneEveryDay, firstHalfPastOne, NY)).toBe(Date.UTC(2026, 10, 2, 6, 30))
      expect(reminderFires(atHalfPastOneEveryDay, openTask, firstHalfPastOne, NY)).toBe(true)
      expect(reminderFires(atHalfPastOneEveryDay, openTask, repeatedHalfPastOne, NY)).toBe(false)
    },
  )
})

describe('parseReminderSchedule', () => {
  const valid = { hour: 17, minute: 0, days: { kind: 'every_day' as const }, timezone: TZ }

  it('accepts a 17:00 every-day Reminder and sorts weekdays', () => {
    expect(parseReminderSchedule(valid)).toEqual(valid)
    expect(parseReminderSchedule({ ...valid, days: { kind: 'weekdays', days: [5, 1, 3] } }).days).toEqual({
      kind: 'weekdays',
      days: [1, 3, 5],
    })
  })

  it('rejects a weekdays Reminder with no weekday, since it could never ring', () => {
    expect(() => parseReminderSchedule({ ...valid, days: { kind: 'weekdays', days: [] } })).toThrow()
  })

  it('rejects clocks and weekdays outside the day, repeated weekdays, and unknown zones', () => {
    expect(() => parseReminderSchedule({ ...valid, hour: 24 })).toThrow()
    expect(() => parseReminderSchedule({ ...valid, minute: 60 })).toThrow()
    expect(() => parseReminderSchedule({ ...valid, minute: 1.5 })).toThrow()
    expect(() => parseReminderSchedule({ ...valid, days: { kind: 'weekdays', days: [0] } })).toThrow()
    expect(() => parseReminderSchedule({ ...valid, days: { kind: 'weekdays', days: [8] } })).toThrow()
    expect(() => parseReminderSchedule({ ...valid, days: { kind: 'weekdays', days: [2, 2] } })).toThrow()
    expect(() => parseReminderSchedule({ ...valid, timezone: 'Mars/Olympus' })).toThrow()
  })
})
