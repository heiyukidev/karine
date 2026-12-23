import { parseClosed, type Task } from '@karine/types'
import type { RecurrenceConfig as BaseRecurrenceConfig } from '@karine/types/series'

/** UI picker chrome for the recurrence frequency control — not domain RecurrenceConfig. */
export const RecurrenceFrequency = {
  '': '',
  daily: 'daily',
  biweekly: 'biweekly',
  weekly: 'weekly',
  monthly: 'monthly',
  firstWeekDayOfMonth: 'firstWeekDayOfMonth',
  quarterly: 'quarterly',
  yearly: 'yearly',
} as const
export type RecurrenceFrequency = (typeof RecurrenceFrequency)[keyof typeof RecurrenceFrequency]

export function parseRecurrenceFrequency(raw: unknown): RecurrenceFrequency | undefined {
  return parseClosed(RecurrenceFrequency, raw)
}

export type Recurrence = BaseRecurrenceConfig & {
  frequency?: RecurrenceFrequency
}

/** Front view adapter: Convex dual-id, Public Task link, UI Recurrence frequency, nested chrome. */
export type TaskView = Omit<Task, 'recurrence'> & {
  _id: string
  recurrence?: Recurrence
  childTasks?: TaskView[]
  updatedAt?: number
  isPublic?: boolean
  publicToken?: string
  calendarName?: string
}
