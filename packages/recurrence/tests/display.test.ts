import { assign, get } from 'lodash'
import { describe, expect, it } from 'vitest'
import * as display from '../display'
import {
  createRecurrenceFromFrequency,
  frequencyToRRule,
  getRecurrenceDisplayText,
  RRULE_OPTIONS,
  recurrencePickerOptions,
  resolveRecurrenceIsActiveOnScheduleEdit,
  rruleToFrequency,
  rruleToText,
} from '../display'
import type { RecurrenceConfig } from '@karine/types/series'

describe('display seam', () => {
  it('does not leak rrule on the interface', () => {
    expect(get(display, 'RRule')).toBeUndefined()
    expect(get(display, 'RRuleSet')).toBeUndefined()
    expect(get(display, 'rrulestr')).toBeUndefined()
    expect(get(display, 'Weekday')).toBeUndefined()
  })
})

describe('frequencyToRRule', () => {
  it('maps picker frequencies to RRULE fragments', () => {
    expect(frequencyToRRule('daily')).toBe('FREQ=DAILY')
    expect(frequencyToRRule('weekly')).toBe('FREQ=WEEKLY')
    expect(frequencyToRRule('biweekly')).toBe('FREQ=WEEKLY;INTERVAL=2')
    expect(frequencyToRRule('monthly')).toBe('FREQ=MONTHLY')
    expect(frequencyToRRule('firstWeekDayOfMonth')).toBe('FREQ=MONTHLY;BYDAY=1MO')
    expect(frequencyToRRule('quarterly')).toBe('FREQ=MONTHLY;INTERVAL=3')
    expect(frequencyToRRule('yearly')).toBe('FREQ=YEARLY')
  })

  it('returns null for empty or unknown frequency', () => {
    expect(frequencyToRRule(null)).toBeNull()
    expect(frequencyToRRule(undefined)).toBeNull()
    expect(frequencyToRRule('')).toBeNull()
    expect(frequencyToRRule('hourly')).toBeNull()
  })
})

describe('rruleToFrequency', () => {
  it('maps preset RRULE fragments back to picker frequencies', () => {
    expect(rruleToFrequency('FREQ=DAILY')).toBe('daily')
    expect(rruleToFrequency('FREQ=WEEKLY')).toBe('weekly')
    expect(rruleToFrequency('FREQ=WEEKLY;INTERVAL=2')).toBe('biweekly')
    expect(rruleToFrequency('FREQ=MONTHLY')).toBe('monthly')
    expect(rruleToFrequency('FREQ=MONTHLY;BYDAY=1MO')).toBe('firstWeekDayOfMonth')
    expect(rruleToFrequency('FREQ=MONTHLY;INTERVAL=3')).toBe('quarterly')
    expect(rruleToFrequency('FREQ=YEARLY')).toBe('yearly')
  })

  it('returns null for missing or custom RRULE', () => {
    expect(rruleToFrequency(undefined)).toBeNull()
    expect(rruleToFrequency('FREQ=WEEKLY;BYDAY=MO')).toBeNull()
  })
})

describe('rruleToText', () => {
  it('renders a daily rule in English', () => {
    expect(rruleToText('FREQ=DAILY')).toBe('every day')
  })

  it('accepts an RRULE: prefix', () => {
    expect(rruleToText('RRULE:FREQ=WEEKLY')).toBe('every week')
  })

  it('returns null for an unparseable string', () => {
    expect(rruleToText('%%%BAD%%%')).toBeNull()
  })
})

describe('getRecurrenceDisplayText', () => {
  it('uses the preset label for a known RRULE', () => {
    expect(
      getRecurrenceDisplayText({
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
      }),
    ).toBe('Daily')
  })

  it('falls back to rrule text for a custom rule', () => {
    expect(
      getRecurrenceDisplayText({
        rrule: 'FREQ=WEEKLY;BYDAY=MO',
        timezone: 'UTC',
        isActive: true,
      }),
    ).toBe('every week on Monday')
  })

  it('returns empty when rrule is missing', () => {
    expect(getRecurrenceDisplayText(undefined)).toBe('')
  })
})

describe('RRULE_OPTIONS', () => {
  it('starts with a no-recurrence choice', () => {
    expect(RRULE_OPTIONS[0]).toEqual({ label: 'No recurrence', value: null })
  })
})

describe('recurrencePickerOptions', () => {
  it('keeps No recurrence when allowNone is true', () => {
    expect(recurrencePickerOptions(true)[0]).toEqual({ label: 'No recurrence', value: null })
  })

  it('omits No recurrence when allowNone is false', () => {
    expect(recurrencePickerOptions(false)[0]).toEqual({ label: 'Daily', value: 'FREQ=DAILY' })
    expect(recurrencePickerOptions(false)).not.toContainEqual({ label: 'No recurrence', value: null })
  })
})

const pausedDaily: RecurrenceConfig = {
  rrule: 'FREQ=DAILY',
  timezone: 'America/New_York',
  exceptionOccurrences: [1_700_000_000_000],
  isActive: false,
  rootTaskId: 'habit_root',
}

const activeDaily: RecurrenceConfig = assign({}, pausedDaily, { isActive: true })

describe('resolveRecurrenceIsActiveOnScheduleEdit', () => {
  it('returns true for a fresh attach', () => {
    expect(resolveRecurrenceIsActiveOnScheduleEdit('FREQ=DAILY')).toBe(true)
  })

  it('keeps an active Series active when the RRULE changes', () => {
    expect(resolveRecurrenceIsActiveOnScheduleEdit('FREQ=WEEKLY', activeDaily)).toBe(true)
  })

  it('keeps a paused Series not-active when saving the same RRULE', () => {
    expect(resolveRecurrenceIsActiveOnScheduleEdit('FREQ=DAILY', pausedDaily)).toBe(false)
  })

  it('keeps a paused Series not-active when the RRULE changes', () => {
    expect(resolveRecurrenceIsActiveOnScheduleEdit('FREQ=WEEKLY', pausedDaily)).toBe(false)
  })

  it('keeps a capped Series active when Recurrence endAt is in the past', () => {
    const cappedDaily: RecurrenceConfig = assign({}, activeDaily, { endAt: 1 })
    expect(resolveRecurrenceIsActiveOnScheduleEdit('FREQ=WEEKLY', cappedDaily)).toBe(true)
  })
})

describe('createRecurrenceFromFrequency', () => {
  it('omits recurrence when clearing frequency on an existing rrule', () => {
    expect(createRecurrenceFromFrequency(null, activeDaily)).toBeUndefined()
  })

  it('returns undefined when clearing frequency without an existing rrule', () => {
    expect(createRecurrenceFromFrequency(null, undefined)).toBeUndefined()
  })

  it('builds rrule, timezone, and isActive for a fresh attach', () => {
    const result = createRecurrenceFromFrequency('daily')

    expect(result).toMatchObject({
      rrule: 'FREQ=DAILY',
      isActive: true,
    })
    expect(typeof get(result, 'timezone')).toBe('string')
    expect(get(result, 'timezone')?.length).toBeGreaterThan(0)
    expect(result).not.toHaveProperty('exceptionDates')
  })

  it('preserves timezone and active state when saving the same schedule', () => {
    const result = createRecurrenceFromFrequency('daily', activeDaily)

    expect(result).toMatchObject({
      rrule: 'FREQ=DAILY',
      timezone: 'America/New_York',
      isActive: true,
      rootTaskId: 'habit_root',
      exceptionOccurrences: activeDaily.exceptionOccurrences,
    })
    expect(result).not.toHaveProperty('exceptionDates')
  })

  it('keeps a paused series paused when saving the same schedule', () => {
    const result = createRecurrenceFromFrequency('daily', pausedDaily)

    expect(result).toMatchObject({
      rrule: 'FREQ=DAILY',
      timezone: 'America/New_York',
      isActive: false,
      rootTaskId: 'habit_root',
    })
  })

  it('keeps a paused series paused when the schedule changes', () => {
    const result = createRecurrenceFromFrequency('weekly', pausedDaily)

    expect(result).toMatchObject({
      rrule: 'FREQ=WEEKLY',
      timezone: 'America/New_York',
      isActive: false,
      rootTaskId: 'habit_root',
    })
  })
})
