import { v } from 'convex/values'

export const reminderDaysValidator = v.union(
  v.object({ kind: v.literal('every_day') }),
  v.object({ kind: v.literal('weekdays'), days: v.array(v.number()) }),
)

export const reminderOwnerValidator = v.union(
  v.object({ kind: v.literal('task'), taskId: v.id('tasks') }),
  v.object({ kind: v.literal('habit'), habitId: v.id('habits') }),
)

export const reminderScheduleArgs = {
  hour: v.number(),
  minute: v.number(),
  days: reminderDaysValidator,
  timezone: v.string(),
}

export const taskReminderScheduleArgs = {
  at: v.number(),
  untilDone: v.boolean(),
  days: reminderDaysValidator,
  timezone: v.string(),
}
