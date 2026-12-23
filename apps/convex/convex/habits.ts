import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { resolveUser } from './lib/auth'
import { pauseForUserInner, reenableForUserInner } from './lib/series'

// Habits moved to the habits table (habitLedger.ts). Store builds that predate the cutover still
// call these Series Habits functions, so the reads answer empty until those builds age out. Pause
// and Re-enable are Series writes now (tasks.pauseSeriesForCurrentUser); the old names keep the
// End button in those builds working.

const taskIdArgs = { taskId: v.string() }
const monthArgs = { taskId: v.string(), monthStart: v.number(), monthEnd: v.number() }

const emptyList = () => query({ args: { orgId: v.string() }, returns: v.array(v.any()), handler: async () => [] })

export const listOverviewForCurrentUser = emptyList()
export const listEndedOverviewForCurrentUser = emptyList()
export const listArchivedOverviewForCurrentUser = emptyList()

export const getDetailForCurrentUser = query({ args: monthArgs, returns: v.null(), handler: async () => null })

export const getScheduledDaysForMonth = query({ args: monthArgs, returns: v.array(v.any()), handler: async () => [] })

export const getTaskEditActionsForCurrentUser = query({
  args: { taskId: v.string(), occurrenceDueTime: v.optional(v.number()) },
  returns: v.null(),
  handler: async () => null,
})

export const pauseForCurrentUser = mutation({
  args: taskIdArgs,
  handler: async (ctx, args) => pauseForUserInner(ctx, await resolveUser(ctx), args.taskId),
})

export const reenableForCurrentUser = mutation({
  args: taskIdArgs,
  handler: async (ctx, args) => reenableForUserInner(ctx, await resolveUser(ctx), args.taskId),
})

export const restoreHabitForCurrentUser = mutation({ args: taskIdArgs, returns: v.null(), handler: async () => null })

export const clearSlotOutcomeForCurrentUser = mutation({
  args: { taskId: v.string(), occurrenceDueTime: v.number() },
  returns: v.null(),
  handler: async () => null,
})
