import { CalendarDate, Time } from '@internationalized/date'
import { get } from 'lodash'
import { frequencyToRRule, rruleToFrequency } from '@karine/recurrence/display'
import type { RecurrenceFrequency } from '@/types/Task'

export const dateToCalendarDate = (dueDate: Date | null): CalendarDate | null => {
  if (!dueDate) return null
  return new CalendarDate(dueDate.getFullYear(), dueDate.getMonth() + 1, dueDate.getDate())
}

export const calendarDateToDate = (dueDate: CalendarDate | null, previous?: Date | null): Date | null => {
  if (!dueDate) return null
  const hours = previous ? previous.getHours() : 0
  const minutes = previous ? previous.getMinutes() : 0
  const seconds = previous ? previous.getSeconds() : 0
  const milliseconds = previous ? previous.getMilliseconds() : 0
  return new Date(
    get(dueDate, 'year'),
    get(dueDate, 'month') - 1,
    get(dueDate, 'day'),
    hours,
    minutes,
    seconds,
    milliseconds,
  )
}

export const dateToTime = (dueTime: Date | null): Time | null => {
  if (!dueTime) return null
  return new Time(dueTime.getHours(), dueTime.getMinutes(), dueTime.getSeconds(), dueTime.getMilliseconds())
}

export const timeToDate = (time: Time | null, previous?: Date | null): Date | null => {
  if (!time) return null
  const day = previous ?? new Date()
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    get(time, 'hour'),
    get(time, 'minute'),
    get(time, 'second'),
    get(time, 'millisecond'),
  )
}

export const rruleToPickerFrequency = (rrule: string | null | undefined): RecurrenceFrequency | null =>
  rruleToFrequency(rrule ?? undefined)

export const pickerFrequencyToRrule = (frequency: RecurrenceFrequency | null): string | null =>
  frequencyToRRule(frequency)
