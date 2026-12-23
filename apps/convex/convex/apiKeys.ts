import { v } from 'convex/values'
import { every, includes, map, pick } from 'lodash'
import { internalMutation, internalQuery, mutation, query } from './_generated/server'
import type { Doc } from './_generated/dataModel'
import { getUserTeamIds, resolveUser } from './lib/auth'
import { scheduleDomainEvent } from './lib/productAnalytics'
import { getDocById } from './lib/getDocById'

export const getByKeyHash = internalQuery({
  args: { keyHash: v.string() },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query('apiKeys')
      .withIndex('by_keyHash', (q) => q.eq('keyHash', args.keyHash))
      .first()
    if (!doc || !doc.isActive) return null
    return doc
  },
})

export const create = internalMutation({
  args: {
    userId: v.string(),
    keyHash: v.string(),
    keyPrefix: v.string(),
    name: v.string(),
    teamIds: v.array(v.string()),
    isActive: v.boolean(),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert('apiKeys', {
      userId: args.userId,
      keyHash: args.keyHash,
      keyPrefix: args.keyPrefix,
      name: args.name,
      teamIds: args.teamIds,
      isActive: args.isActive,
    })
    await scheduleDomainEvent(ctx, {
      distinctId: args.userId,
      event: 'api_key_created_internal',
      properties: { api_key_id: String(id), team_count: args.teamIds.length },
    })
    return id
  },
})

export const listByUserId = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query('apiKeys')
      .withIndex('by_userId', (q) => q.eq('userId', args.userId))
      .collect()
  },
})

export const deactivate = internalMutation({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    let existing = null
    try {
      existing = await getDocById(ctx, 'apiKeys', args.id)
    } catch {
      return null
    }
    if (!existing) return null
    await ctx.db.patch(existing._id, { isActive: false })
    await scheduleDomainEvent(ctx, {
      distinctId: existing.userId,
      event: 'api_key_deactivated_internal',
      properties: { api_key_id: String(existing._id) },
    })
    return existing._id
  },
})

export const listForCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return []

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) return []

    const keys = await ctx.db
      .query('apiKeys')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .collect()

    return map(keys, (k) => pick(k, ['_id', 'name', 'keyPrefix', 'teamIds', 'isActive', '_creationTime']))
  },
})

export const createForCurrentUser = mutation({
  args: {
    name: v.string(),
    keyHash: v.string(),
    keyPrefix: v.string(),
    teamIds: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    const userTeamIds = await getUserTeamIds(ctx, user._id)
    if (!every(args.teamIds, (tid) => includes(userTeamIds, tid))) {
      throw new Error('Invalid team selection')
    }

    const id = await ctx.db.insert('apiKeys', {
      userId: user._id,
      keyHash: args.keyHash,
      keyPrefix: args.keyPrefix,
      name: args.name,
      teamIds: args.teamIds,
      isActive: true,
    })

    const doc = await ctx.db.get(id)
    if (!doc) throw new Error('Failed to load API key')
    await scheduleDomainEvent(ctx, {
      distinctId: user._id as string,
      event: 'api_key_created',
      properties: { api_key_id: String(id), team_count: args.teamIds.length },
    })
    return pick(doc, ['_id', 'name', 'keyPrefix', 'teamIds', 'isActive', '_creationTime'])
  },
})

export const revokeForCurrentUser = mutation({
  args: { apiKeyId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    let existing = null as Doc<'apiKeys'> | null
    try {
      existing = await getDocById(ctx, 'apiKeys', args.apiKeyId)
    } catch {
      throw new Error('API key not found')
    }
    if (!existing) throw new Error('API key not found')
    if (existing.userId !== user._id) throw new Error('Access denied')

    await ctx.db.patch(existing._id, { isActive: false })
    await scheduleDomainEvent(ctx, {
      distinctId: user._id as string,
      event: 'api_key_revoked',
      properties: { api_key_id: String(existing._id) },
    })
    return existing._id
  },
})
