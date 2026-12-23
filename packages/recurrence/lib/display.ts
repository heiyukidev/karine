import { getUserTimezone } from '@karine/datetime'
import { SERIES_KIND, seriesState, type RecurrenceConfig } from '@karine/types/series'
import { assign, filter, find, get, includes, toPairs } from 'lodash'
import { RRule } from 'rrule'

export type RecurrenceDisplayFrequency =
  | 'daily'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'firstWeekDayOfMonth'
  | 'quarterly'
  | 'yearly'

const FREQUENCY_TO_RRULE: Record<RecurrenceDisplayFrequency, string> = {
  daily: 'FREQ=DAILY',
  weekly: 'FREQ=WEEKLY',
  biweekly: 'FREQ=WEEKLY;INTERVAL=2',
  monthly: 'FREQ=MONTHLY',
  firstWeekDayOfMonth: 'FREQ=MONTHLY;BYDAY=1MO',
  quarterly: 'FREQ=MONTHLY;INTERVAL=3',
  yearly: 'FREQ=YEARLY',
}

export const RRULE_OPTIONS: { label: string; value: string | null }[] = [
  { label: 'No recurrence', value: null },
  { label: 'Daily', value: 'FREQ=DAILY' },
  { label: 'Weekly', value: 'FREQ=WEEKLY' },
  { label: 'Biweekly', value: 'FREQ=WEEKLY;INTERVAL=2' },
  { label: 'Monthly', value: 'FREQ=MONTHLY' },
  { label: 'First Monday of the month', value: 'FREQ=MONTHLY;BYDAY=1MO' },
  { label: 'Quarterly', value: 'FREQ=MONTHLY;INTERVAL=3' },
  { label: 'Yearly', value: 'FREQ=YEARLY' },
]

export const recurrencePickerOptions = (allowNone: boolean): { label: string; value: string | null }[] =>
  allowNone ? RRULE_OPTIONS : filter(RRULE_OPTIONS, (option) => option.value != null)

export const frequencyToRRule = (frequency: string | null | undefined): string | null => {
  if (!frequency) return null
  return get(FREQUENCY_TO_RRULE, frequency) ?? null
}

export const rruleToFrequency = (rrule: string | undefined): RecurrenceDisplayFrequency | null => {
  if (!rrule) return null
  const normalized = rrule.toUpperCase()
  const match = find(toPairs(FREQUENCY_TO_RRULE), ([, value]) => value.toUpperCase() === normalized)
  return match ? (match[0] as RecurrenceDisplayFrequency) : null
}

export const rruleToText = (rrule: string): string | null => {
  try {
    const normalized = rrule.replace(/^RRULE:/i, '')
    const rule = RRule.fromString(`RRULE:${normalized}`)
    return rule.toText()
  } catch {
    return null
  }
}

export const getRecurrenceDisplayText = (recurrence: RecurrenceConfig | undefined): string => {
  if (!recurrence?.rrule) return ''
  const match = find(RRULE_OPTIONS, (o) => o.value?.toUpperCase() === recurrence.rrule.toUpperCase())
  if (match) return match.label
  return rruleToText(recurrence.rrule) ?? 'Custom recurrence'
}

export const resolveRecurrenceIsActiveOnScheduleEdit = (
  _newRrule: string,
  existingRecurrence?: RecurrenceConfig,
): boolean => {
  const kind = get(seriesState({ recurrence: existingRecurrence }), 'kind')
  return !includes([SERIES_KIND.karinePaused, SERIES_KIND.googleOff], kind)
}

export const createRecurrenceFromFrequency = (
  frequency: RecurrenceDisplayFrequency | null,
  existingRecurrence?: RecurrenceConfig,
): RecurrenceConfig | undefined => {
  const rrule = frequencyToRRule(frequency)
  if (!rrule) return undefined

  return assign({}, existingRecurrence, {
    rrule,
    timezone: get(existingRecurrence, 'timezone') || getUserTimezone(),
    isActive: resolveRecurrenceIsActiveOnScheduleEdit(rrule, existingRecurrence),
  })
}
