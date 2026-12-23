import { v } from 'convex/values'
import { internalMutation, mutation, query } from './_generated/server'
import { resolveUser } from './lib/auth'
import {
  claimDueReminders as claimDueRemindersInner,
  createHabitReminder,
  createTaskReminder,
  createTaskReminderAt,
  listHabitReminders,
  listTaskReminders,
  removeReminder,
  updateReminder,
  updateTaskReminderAt,
} from './lib/reminders'
import { reminderDaysValidator, reminderScheduleArgs, taskReminderScheduleArgs } from './lib/reminderValidators'

const reminderRowValidator = v.object({
  _id: v.id('reminders'),
  hour: v.number(),
  minute: v.number(),
  days: reminderDaysValidator,
})

const taskReminderRowValidator = v.object({
  _id: v.id('reminders'),
  hour: v.number(),
  minute: v.number(),
  days: reminderDaysValidator,
  at: v.number(),
  untilDone: v.boolean(),
})

export const listForTask = query({
  args: { taskId: v.string() },
  returns: v.array(taskReminderRowValidator),
  handler: async (ctx, args) => listTaskReminders(ctx, await resolveUser(ctx), args.taskId),
})

export const create = mutation({
  args: { taskId: v.string(), ...reminderScheduleArgs },
  returns: v.id('reminders'),
  handler: async (ctx, args) => createTaskReminder(ctx, await resolveUser(ctx), args, Date.now()),
})

export const createForTask = mutation({
  args: { taskId: v.string(), ...taskReminderScheduleArgs },
  returns: v.id('reminders'),
  handler: async (ctx, args) => createTaskReminderAt(ctx, await resolveUser(ctx), args, Date.now()),
})

export const updateForTask = mutation({
  args: { reminderId: v.id('reminders'), ...taskReminderScheduleArgs },
  returns: v.null(),
  handler: async (ctx, args) => {
    await updateTaskReminderAt(ctx, await resolveUser(ctx), args, Date.now())
    return null
  },
})

export const listForHabit = query({
  args: { habitId: v.id('habits') },
  returns: v.array(reminderRowValidator),
  handler: async (ctx, args) => listHabitReminders(ctx, await resolveUser(ctx), args.habitId),
})

export const createForHabit = mutation({
  args: { habitId: v.id('habits'), ...reminderScheduleArgs },
  returns: v.id('reminders'),
  handler: async (ctx, args) => createHabitReminder(ctx, await resolveUser(ctx), args, Date.now()),
})

export const update = mutation({
  args: { reminderId: v.id('reminders'), ...reminderScheduleArgs },
  returns: v.null(),
  handler: async (ctx, args) => {
    await updateReminder(ctx, await resolveUser(ctx), args, Date.now())
    return null
  },
})

export const remove = mutation({
  args: { reminderId: v.id('reminders') },
  returns: v.null(),
  handler: async (ctx, args) => {
    await removeReminder(ctx, await resolveUser(ctx), args.reminderId)
    return null
  },
})

export const claimDueReminders = internalMutation({
  args: { nowMs: v.number() },
  returns: v.array(
    v.union(
      v.object({
        kind: v.literal('task'),
        reminderId: v.id('reminders'),
        headTaskId: v.id('tasks'),
        title: v.string(),
        description: v.optional(v.string()),
        teamId: v.string(),
        ownerId: v.string(),
      }),
      v.object({
        kind: v.literal('habit'),
        reminderId: v.id('reminders'),
        habitId: v.id('habits'),
        title: v.string(),
        body: v.string(),
        ownerId: v.id('users'),
      }),
    ),
  ),
  handler: async (ctx, args) => claimDueRemindersInner(ctx, args.nowMs),
})
