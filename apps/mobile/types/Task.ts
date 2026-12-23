import type { Task } from '@karine/types'

/** Mobile list chrome adapter: domain Task plus calendar name from the persistence blob. */
export type TaskView = Task & {
  calendarName?: string
}
