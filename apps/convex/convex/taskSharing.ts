import { filter } from 'lodash'
import { ConvexError, v } from 'convex/values'
import { internalMutation, mutation, query } from './_generated/server'
import { resolveUser } from './lib/auth'
import { recordWrite } from './lib/activity'
import { loadSharedInboxTasksForUser } from './lib/taskShareAuthz'
import { assertTaskInScope, assertTaskSubtreeInScope, assertTeamInScope, toolScopeValidator } from './lib/toolScope'
import {
  dropMyMembershipHandler,
  getShareStateForTaskHandler,
  listDelegatesForTaskHandler,
  listShareHistoryForTaskHandler,
  placeMembershipHandler,
  shareToContactHandler,
  toggleMyDoneHandler,
  unshareFromContactHandler,
  unshareFromUserHandler,
} from './lib/taskShare'

export { getMembershipSummaryForTask } from './lib/taskShareAuthz'
export {
  copyParentMembershipsToChild,
  dropMyMembershipHandler,
  getShareStateForTaskHandler,
  listShareHistoryForTaskHandler,
  placeMembershipHandler,
  shareToContactHandler,
  toggleMyDoneHandler,
  unshareFromContactHandler,
  unshareFromUserHandler,
} from './lib/taskShare'

export const shareToContact = mutation({
  args: {
    taskId: v.string(),
    contactId: v.id('contacts'),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await shareToContactHandler(ctx, args, user)
  },
})

export const unshareFromContact = mutation({
  args: {
    taskId: v.string(),
    contactId: v.id('contacts'),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await unshareFromContactHandler(ctx, args, user)
  },
})

export const unshareFromUser = mutation({
  args: {
    taskId: v.string(),
    userId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await unshareFromUserHandler(ctx, args, user)
  },
})

export const placeMembership = mutation({
  args: {
    taskId: v.string(),
    teamId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await placeMembershipHandler(ctx, args, user)
  },
})

export const dropMyMembership = mutation({
  args: { taskId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    await dropMyMembershipHandler(ctx, args, user)
  },
})

export const toggleMyDone = mutation({
  args: {
    taskId: v.string(),
    myDone: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await recordWrite(
      ctx,
      { userId: user._id, actor: { kind: 'you' }, toolName: 'toggle_my_done', toolArgs: { ...args } },
      () => toggleMyDoneHandler(ctx, args, user),
    )
  },
})

export const listSharedInboxForCurrentUser = query({
  args: {
    status: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return []

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) return []

    const tasks = await loadSharedInboxTasksForUser(ctx, user._id as string)
    if (args.status) {
      return filter(tasks, (task) => task.status === args.status)
    }
    return tasks
  },
})

export const getShareStateForTask = query({
  args: { taskId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return null

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) return null

    return await getShareStateForTaskHandler(ctx, args, user)
  },
})

export const listDelegatesForTask = query({
  args: { taskId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await listDelegatesForTaskHandler(ctx, args, user)
  },
})

export const listShareHistoryForTask = query({
  args: { taskId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await listShareHistoryForTaskHandler(ctx, args, user)
  },
})

export const shareToContactForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
    contactId: v.id('contacts'),
  },
  returns: v.object({ sharedTaskCount: v.number() }),
  handler: async (ctx, args) => {
    await assertTaskSubtreeInScope(ctx, args.scope, args.taskId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return await shareToContactHandler(ctx, { taskId: args.taskId, contactId: args.contactId }, user)
  },
})

export const unshareFromContactForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
    contactId: v.id('contacts'),
  },
  returns: v.object({ removedMembershipCount: v.number() }),
  handler: async (ctx, args) => {
    await assertTaskSubtreeInScope(ctx, args.scope, args.taskId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return await unshareFromContactHandler(ctx, { taskId: args.taskId, contactId: args.contactId }, user)
  },
})

export const placeMembershipForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
    teamId: v.string(),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    assertTeamInScope(args.scope, args.teamId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return await placeMembershipHandler(ctx, { taskId: args.taskId, teamId: args.teamId }, user)
  },
})

export const toggleMyDoneForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
    myDone: v.boolean(),
  },
  returns: v.object({ myDoneAt: v.union(v.number(), v.null()) }),
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return await toggleMyDoneHandler(ctx, { taskId: args.taskId, myDone: args.myDone }, user)
  },
})
