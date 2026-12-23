import { v } from 'convex/values'
import { find, includes } from 'lodash'
import { DateTime } from 'luxon'
import { Priority } from '@karine/types'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, type MutationCtx } from './_generated/server'
import { createTaskReminder } from './lib/reminders'
import { createForUserInner } from './lib/taskWrite'
import { loadTeamsForUserId } from './lib/teamMemberLinks'
import { createPersonalInboxForUser } from './lib/teamWrite'
import { userEmailFields } from './lib/userEmail'

export const run = internalMutation({
  args: {
    clerkId: v.optional(v.string()),
    email: v.optional(v.string()),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    timezone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const timezone = args.timezone ?? 'Europe/Paris'
    const user = await upsertSeedUser(ctx, {
      clerkId: args.clerkId ?? 'seed:dev-user',
      email: args.email ?? 'seed@karine.local',
      firstName: args.firstName ?? 'Seed',
      lastName: args.lastName ?? 'User',
    })
    const inbox = await ensureInbox(ctx, user)

    const nowMs = Date.now()
    const today = DateTime.fromMillis(nowMs, { zone: timezone }).startOf('day')

    const groceries = await createForUserInner(ctx, user, {
      createId: 'seed:task:groceries',
      teamId: inbox._id,
      title: 'Buy groceries',
      description: 'Milk, eggs, coffee.',
      priority: Priority.Medium,
      dueTime: today.plus({ days: 1 }).set({ hour: 18 }).toMillis(),
    })
    const taxes = await createForUserInner(ctx, user, {
      createId: 'seed:task:taxes',
      teamId: inbox._id,
      title: 'File tax return',
      priority: Priority.High,
    })
    const habit = await createForUserInner(ctx, user, {
      createId: 'seed:habit:stretch',
      teamId: inbox._id,
      title: 'Morning stretch',
      dueTime: today.set({ hour: 8 }).toMillis(),
      recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: true },
    })
    if (!groceries || !taxes || !habit) throw new Error('Seed Task create failed')

    const reminderId = await ensureReminder(ctx, user, groceries._id, timezone, nowMs)

    return {
      userId: user._id,
      clerkId: user.clerkId,
      orgId: inbox.orgId,
      teamId: inbox._id,
      taskIds: [groceries._id, taxes._id],
      habitTaskId: habit._id,
      reminderId,
    }
  },
})

const upsertSeedUser = async (
  ctx: MutationCtx,
  args: { clerkId: string; email: string; firstName: string; lastName: string },
): Promise<Doc<'users'>> => {
  const existing = await ctx.db
    .query('users')
    .withIndex('by_clerkId', (q) => q.eq('clerkId', args.clerkId))
    .unique()
  if (existing) return existing

  const userId = await ctx.db.insert('users', {
    clerkId: args.clerkId,
    firstName: args.firstName,
    lastName: args.lastName,
    ...userEmailFields(args.email),
    isActive: true,
    isBlocked: false,
    isEmailValid: true,
    isAgreeingToTermsOfService: true,
  })
  const user = await ctx.db.get(userId)
  if (!user) throw new Error('Seed User insert failed')
  return user
}

const ensureInbox = async (ctx: MutationCtx, user: Doc<'users'>): Promise<Doc<'teams'>> => {
  const userId = user._id as string
  const teams = await loadTeamsForUserId(ctx, userId)
  const existing = find(teams, (team) => !team.isDeletable && includes(team.ownerIds, userId))
  if (existing) return existing
  const team = await ctx.db.get(await createPersonalInboxForUser(ctx, userId))
  if (!team) throw new Error('Seed Inbox insert failed')
  return team
}

const ensureReminder = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  taskId: Id<'tasks'>,
  timezone: string,
  nowMs: number,
): Promise<Id<'reminders'>> => {
  const existing = await ctx.db
    .query('reminders')
    .withIndex('by_owner_taskId', (q) => q.eq('owner.taskId', taskId))
    .first()
  if (existing) return existing._id
  return await createTaskReminder(
    ctx,
    user,
    { taskId, hour: 17, minute: 30, days: { kind: 'every_day' }, timezone },
    nowMs,
  )
}
