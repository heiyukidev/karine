import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { resolveUser } from './lib/auth'
import {
  linkTaskToHabit,
  listChecksForTask,
  listLinksForHabit,
  listLinksForTask,
  setHabitLinkCounting,
  unlinkHabitLink,
} from './lib/habitLinks'
import { habitPhaseValidator } from './lib/habitValidators'

export const link = mutation({
  args: { taskId: v.string(), habitId: v.id('habits') },
  returns: v.id('habitLinks'),
  handler: async (ctx, args) => linkTaskToHabit(ctx, await resolveUser(ctx), args),
})

export const setCounting = mutation({
  args: { linkId: v.id('habitLinks'), counting: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await setHabitLinkCounting(ctx, await resolveUser(ctx), args)
    return null
  },
})

export const unlink = mutation({
  args: { linkId: v.id('habitLinks') },
  returns: v.null(),
  handler: async (ctx, args) => {
    await unlinkHabitLink(ctx, await resolveUser(ctx), args)
    return null
  },
})

export const linksForTask = query({
  args: { taskId: v.string() },
  returns: v.array(
    v.object({
      _id: v.id('habitLinks'),
      habitId: v.id('habits'),
      taskId: v.id('tasks'),
      counting: v.boolean(),
      habitTitle: v.string(),
      habitPhase: habitPhaseValidator,
      linkedAt: v.number(),
    }),
  ),
  handler: async (ctx, args) => listLinksForTask(ctx, await resolveUser(ctx), args.taskId),
})

export const linksForHabit = query({
  args: { habitId: v.id('habits') },
  returns: v.array(
    v.object({
      _id: v.id('habitLinks'),
      habitId: v.id('habits'),
      taskId: v.id('tasks'),
      counting: v.boolean(),
      taskTitle: v.union(v.string(), v.null()),
      linkedAt: v.number(),
    }),
  ),
  handler: async (ctx, args) => listLinksForHabit(ctx, await resolveUser(ctx), args.habitId),
})

export const checksForTask = query({
  args: { taskId: v.string() },
  returns: v.array(
    v.object({
      _id: v.id('habitChecks'),
      habitId: v.id('habits'),
      habitTitle: v.string(),
      at: v.number(),
      reversedAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx, args) => listChecksForTask(ctx, await resolveUser(ctx), args.taskId),
})
