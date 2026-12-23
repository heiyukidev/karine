import { ConvexError, v } from 'convex/values'
import { map } from 'lodash'
import { internalMutation, internalQuery, mutation, query } from './_generated/server'
import { queryAsOfMs } from './lib/asOf'
import { resolveUser } from './lib/auth'
import {
  addHabitCheckToPeriod,
  createHabit,
  editHabit,
  listHabitLedger,
  markHabitDone,
  transitionHabit,
  undoHabitCheck,
  type HabitLifecycleVerb,
} from './lib/habitLedger'
import { listHabitThreadHistory } from './lib/habitLinks'
import { habitCheckSourceValidator, habitPhaseValidator } from './lib/habitValidators'

export const ledger = query({
  // `asOfMs` is the client's query clock (see `queryAsOfMs`); the client rolls it past a period end.
  args: { orgId: v.id('orgs'), asOfMs: v.optional(v.number()) },
  returns: v.array(
    v.object({
      _id: v.id('habits'),
      title: v.string(),
      rrule: v.string(),
      timezone: v.string(),
      phase: habitPhaseValidator,
      target: v.number(),
      count: v.number(),
      periodStartMs: v.number(),
      periodEndMs: v.number(),
      recentPeriods: v.array(v.object({ startMs: v.number(), count: v.number() })),
    }),
  ),
  handler: async (ctx, args) => listHabitLedger(ctx, await resolveUser(ctx), args.orgId, queryAsOfMs(args.asOfMs)),
})

export const history = query({
  args: { habitId: v.id('habits'), asOfMs: v.optional(v.number()) },
  returns: v.array(
    v.object({
      startMs: v.number(),
      endMs: v.number(),
      count: v.number(),
      checks: v.array(
        v.object({
          _id: v.id('habitChecks'),
          at: v.number(),
          source: habitCheckSourceValidator,
          reversedAt: v.optional(v.number()),
          taskTitle: v.optional(v.union(v.string(), v.null())),
        }),
      ),
    }),
  ),
  handler: async (ctx, args) =>
    listHabitThreadHistory(ctx, await resolveUser(ctx), args.habitId, queryAsOfMs(args.asOfMs)),
})

export const create = mutation({
  args: { orgId: v.id('orgs'), title: v.string(), rrule: v.string(), target: v.number(), timezone: v.string() },
  returns: v.id('habits'),
  handler: async (ctx, args) => createHabit(ctx, await resolveUser(ctx), args),
})

export const edit = mutation({
  args: {
    habitId: v.id('habits'),
    title: v.optional(v.string()),
    rrule: v.optional(v.string()),
    target: v.optional(v.number()),
    timezone: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await editHabit(ctx, await resolveUser(ctx), args)
    return null
  },
})

/** MCP read of the Habits ledger: each Habit with its target and the current period's count. */
export const listForUser = internalQuery({
  args: { userId: v.id('users'), orgId: v.id('orgs') },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return map(await listHabitLedger(ctx, user, args.orgId, Date.now()), ({ _id, recentPeriods: _recent, ...row }) => ({
      habitId: _id,
      ...row,
    }))
  },
})

/** MCP Habit edit: the same write as the Habits page's Edit. */
export const editForUser = internalMutation({
  args: {
    userId: v.id('users'),
    habitId: v.id('habits'),
    title: v.optional(v.string()),
    rrule: v.optional(v.string()),
    target: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { userId, ...args }) => {
    const user = await ctx.db.get(userId)
    if (!user) throw new ConvexError('User not found')
    await editHabit(ctx, user, args)
    return null
  },
})

const lifecycle = (verb: HabitLifecycleVerb) =>
  mutation({
    args: { habitId: v.id('habits') },
    returns: v.null(),
    handler: async (ctx, args) => {
      await transitionHabit(ctx, await resolveUser(ctx), args.habitId, verb)
      return null
    },
  })

export const end = lifecycle('end')
export const resume = lifecycle('resume')
export const archive = lifecycle('archive')
export const restore = lifecycle('restore')

export const done = mutation({
  args: { habitId: v.id('habits') },
  returns: v.id('habitChecks'),
  handler: async (ctx, args) => markHabitDone(ctx, await resolveUser(ctx), args.habitId, Date.now()),
})

export const addToPeriod = mutation({
  args: { habitId: v.id('habits'), periodStartMs: v.number() },
  returns: v.id('habitChecks'),
  handler: async (ctx, args) => addHabitCheckToPeriod(ctx, await resolveUser(ctx), args, Date.now()),
})

export const undo = mutation({
  args: { habitId: v.id('habits'), checkId: v.optional(v.id('habitChecks')) },
  returns: v.id('habitChecks'),
  handler: async (ctx, args) => undoHabitCheck(ctx, await resolveUser(ctx), args, Date.now()),
})
