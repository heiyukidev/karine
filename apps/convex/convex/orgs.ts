import { ConvexError, v } from 'convex/values'
import { compact, filter, includes, head, map, uniq } from 'lodash'
import { internalMutation, internalQuery, mutation, query, type QueryCtx } from './_generated/server'
import { loadTeamsForUserId, replaceTeamMemberLinksForTeam } from './lib/teamMemberLinks'
import { getDocById } from './lib/getDocById'
import { scheduleDomainEvent } from './lib/productAnalytics'
import type { Doc } from './_generated/dataModel'

export const MAX_OWNED_ORGS = 25

// Reached through the user's teams rather than a scan of every org: every org a user creates starts with an Inbox
// team they belong to, and a full-table read let anyone who created enough orgs slow or break every user's org list.
const loadOwnedOrgs = async (ctx: Pick<QueryCtx, 'db'>, userId: string): Promise<Doc<'orgs'>[]> => {
  const teams = await loadTeamsForUserId(ctx, userId)
  const orgIds = uniq(map(teams, 'orgId'))
  const orgs = compact(await Promise.all(map(orgIds, (orgId) => getDocById(ctx, 'orgs', orgId))))
  return filter(orgs, (org) => includes(org.ownerIds, userId))
}

export const upsert = internalMutation({
  args: {
    name: v.string(),
    ownerIds: v.array(v.string()),
    isActive: v.optional(v.boolean()),
    pictureUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const orgId = await ctx.db.insert('orgs', {
      name: args.name,
      ownerIds: args.ownerIds,
      isActive: args.isActive ?? true,
      pictureUrl: args.pictureUrl,
    })
    const actorId = head(args.ownerIds)
    if (actorId) {
      await scheduleDomainEvent(ctx, {
        distinctId: actorId,
        event: 'org_created',
        properties: { org_id: String(orgId) },
      })
    }
    return orgId
  },
})

/** Loads an org by a raw id string, or null when the id is not an `orgs` id. Never reads another table. */
const loadOrg = async (ctx: QueryCtx, rawId: string) => {
  const orgId = ctx.db.normalizeId('orgs', rawId)
  return orgId ? await ctx.db.get(orgId) : null
}

export const getById = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, args) => loadOrg(ctx, args.id),
})

export const update = internalMutation({
  args: {
    id: v.string(),
    name: v.optional(v.string()),
    pictureUrl: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
    ownerIds: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const existing = await loadOrg(ctx, args.id)
    if (!existing) return null

    const patch: Record<string, unknown> = {}
    if (args.name !== undefined) patch.name = args.name
    if (args.pictureUrl !== undefined) patch.pictureUrl = args.pictureUrl
    if (args.isActive !== undefined) patch.isActive = args.isActive
    if (args.ownerIds !== undefined) patch.ownerIds = args.ownerIds

    await ctx.db.patch(existing._id, patch)
    const actorId = head(existing.ownerIds)
    if (actorId) {
      await scheduleDomainEvent(ctx, {
        distinctId: actorId,
        event: 'org_updated',
        properties: { org_id: String(existing._id) },
      })
    }
    return existing._id
  },
})

export const listByOwner = internalQuery({
  args: {
    ownerId: v.string(),
    name: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const allOrgs = await ctx.db.query('orgs').collect()

    return filter(allOrgs, (org) => {
      if (!org.ownerIds.includes(args.ownerId)) return false
      if (args.isActive !== undefined && org.isActive !== args.isActive) return false
      if (args.name && !includes(org.name.toLowerCase(), args.name.toLowerCase())) return false
      return true
    })
  },
})

export const listForCurrentUser = query({
  args: {
    name: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return []

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()

    if (!user) return []

    const ownedOrgs = await loadOwnedOrgs(ctx, user._id as string)

    return filter(ownedOrgs, (org) => {
      if (args.isActive !== undefined && org.isActive !== args.isActive) return false
      if (args.name && !includes(org.name.toLowerCase(), args.name.toLowerCase())) return false
      return true
    })
  },
})

export const softDelete = internalMutation({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const existing = await loadOrg(ctx, args.id)
    if (!existing) return null

    await ctx.db.patch(existing._id, { isActive: false })
    const actorId = head(existing.ownerIds)
    if (actorId) {
      await scheduleDomainEvent(ctx, {
        distinctId: actorId,
        event: 'org_soft_deleted',
        properties: { org_id: String(existing._id) },
      })
    }
    return existing._id
  },
})

export const createForCurrentUser = mutation({
  args: {
    name: v.string(),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) throw new ConvexError('Not authenticated')

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) throw new ConvexError('User not found')

    const trimmedName = args.name.trim()
    if (!trimmedName) throw new Error('Organization name is required')

    const userId = user._id as string
    const activeOwned = filter(await loadOwnedOrgs(ctx, userId), 'isActive')
    if (activeOwned.length >= MAX_OWNED_ORGS) {
      throw new ConvexError(`You can own at most ${MAX_OWNED_ORGS} organizations`)
    }

    const orgId = await ctx.db.insert('orgs', {
      name: trimmedName,
      ownerIds: [userId],
      isActive: true,
    })

    const teamId = await ctx.db.insert('teams', {
      name: 'Inbox',
      orgId: orgId as unknown as string,
      ownerIds: [userId],
      memberIds: [userId],
      isActive: true,
      isDeletable: false,
    })
    await replaceTeamMemberLinksForTeam(ctx, teamId, [userId], [userId])

    await scheduleDomainEvent(ctx, {
      distinctId: userId,
      event: 'org_created_for_user',
      properties: { org_id: String(orgId), team_id: String(teamId) },
    })

    const org = await ctx.db.get(orgId)
    const team = await ctx.db.get(teamId)

    return { org, team }
  },
})
