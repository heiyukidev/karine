import { CalendarDate, Time } from '@internationalized/date'
import { describe, expect, it } from 'vitest'
import {
  calendarDateToDate,
  dateToCalendarDate,
  dateToTime,
  pickerFrequencyToRrule,
  rruleToPickerFrequency,
  timeToDate,
} from './taskEditInputValues'

describe('task edit date/recurrence input adapters', () => {
  it('round-trips a day-level due Date through CalendarDate', () => {
    const due = new Date(2026, 3, 1)
    expect(dateToCalendarDate(due)).toEqual(new CalendarDate(2026, 4, 1))
    const back = calendarDateToDate(new CalendarDate(2026, 4, 1))
    expect(back?.getFullYear()).toBe(2026)
    expect(back?.getMonth()).toBe(3)
    expect(back?.getDate()).toBe(1)
    expect(back?.getHours()).toBe(0)
    expect(back?.getMinutes()).toBe(0)
  })

  it('round-trips due time-of-day through Time', () => {
    const due = new Date(2026, 3, 1, 14, 30, 15, 250)
    expect(dateToTime(due)).toEqual(new Time(14, 30, 15, 250))
    const back = timeToDate(new Time(14, 30, 15, 250), due)
    expect(back?.getFullYear()).toBe(2026)
    expect(back?.getMonth()).toBe(3)
    expect(back?.getDate()).toBe(1)
    expect(back?.getHours()).toBe(14)
    expect(back?.getMinutes()).toBe(30)
    expect(back?.getSeconds()).toBe(15)
    expect(back?.getMilliseconds()).toBe(250)
  })

  it('round-trips rrule through picker frequency', () => {
    expect(rruleToPickerFrequency('FREQ=DAILY')).toBe('daily')
    expect(pickerFrequencyToRrule('daily')).toBe('FREQ=DAILY')
    expect(rruleToPickerFrequency(null)).toBeNull()
    expect(pickerFrequencyToRrule(null)).toBeNull()
  })
})
