import { v } from 'convex/values'
import { compact, every, filter, includes, map, uniqBy } from 'lodash'
import { mutation, query, internalMutation, internalQuery } from './_generated/server'
import { getUserTeamIds, resolveUser } from './lib/auth'
import { scheduleDomainEvent } from './lib/productAnalytics'
import { getDocById } from './lib/getDocById'

export const upsert = internalMutation({
  args: {
    name: v.string(),
    userId: v.string(),
    orgId: v.string(),
    teamIds: v.array(v.string()),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert('dashboards', {
      name: args.name,
      userId: args.userId,
      orgId: args.orgId,
      teamIds: args.teamIds,
      isActive: args.isActive ?? true,
    })
    await scheduleDomainEvent(ctx, {
      distinctId: args.userId,
      event: 'dashboard_upserted_internal',
      properties: {
        dashboard_id: String(id),
        org_id: args.orgId,
        team_count: args.teamIds.length,
      },
    })
    return id
  },
})

export const getById = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    return await findById(ctx, args.id)
  },
})

export const listByUser = internalQuery({
  args: {
    userId: v.string(),
    fallbackUserId: v.optional(v.string()),
    orgId: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const candidateIds = compact([args.userId, args.fallbackUserId])

    const resultSets = await Promise.all(
      map(candidateIds, (uid) =>
        ctx.db
          .query('dashboards')
          .withIndex('by_userId', (q) => q.eq('userId', uid))
          .order('desc')
          .collect(),
      ),
    )

    const merged = uniqBy(resultSets.flat(), '_id')

    return filter(merged, (d) => {
      if (args.isActive !== undefined && d.isActive !== args.isActive) return false
      if (args.orgId && d.orgId !== args.orgId) return false
      return true
    })
  },
})

export const update = internalMutation({
  args: {
    id: v.string(),
    name: v.optional(v.string()),
    teamIds: v.optional(v.array(v.string())),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const existing = await findById(ctx, args.id)
    if (!existing) return null

    const patch: Record<string, unknown> = {}
    if (args.name !== undefined) patch.name = args.name
    if (args.teamIds !== undefined) patch.teamIds = args.teamIds
    if (args.isActive !== undefined) patch.isActive = args.isActive

    await ctx.db.patch(existing._id, patch)
    return existing._id
  },
})

const verifyOrgAccess = async (ctx: any, userId: string, orgId: string) => {
  let org = null
  try {
    org = await getDocById(ctx, 'orgs', orgId)
  } catch {}
  if (!org) throw new Error('Org not found')
  if (includes(org.ownerIds, userId)) return
  const userTeamIds = await getUserTeamIds(ctx, userId, orgId)
  if (userTeamIds.length === 0) throw new Error('Access denied')
}

const verifyTeamsInOrg = async (ctx: any, teamIds: string[], orgId: string) => {
  if (teamIds.length === 0) return
  const orgTeams = await ctx.db
    .query('teams')
    .withIndex('by_orgId', (q: any) => q.eq('orgId', orgId))
    .collect()
  const orgTeamIdSet = new Set(map(orgTeams, (t: any) => t._id as string))
  const invalid = filter(teamIds, (tid) => !orgTeamIdSet.has(tid))
  if (invalid.length > 0) {
    throw new Error(`Teams not in org: ${invalid.join(', ')}`)
  }
}

const findById = async (ctx: any, id: string) => {
  try {
    return await getDocById(ctx, 'dashboards', id)
  } catch {
    return null
  }
}

export const listForCurrentUser = query({
  args: { orgId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return []

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) return []

    const results = await ctx.db
      .query('dashboards')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .collect()

    return filter(results, (d) => d.orgId === args.orgId && d.isActive !== false)
  },
})

export const getForCurrentUser = query({
  args: { dashboardId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return null

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) return null

    const dash = await findById(ctx, args.dashboardId)
    if (!dash) return null
    if (dash.userId !== user._id) return null

    return dash
  },
})

export const createForCurrentUser = mutation({
  args: {
    name: v.string(),
    orgId: v.string(),
    teamIds: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    const userId = user._id as string
    await verifyOrgAccess(ctx, userId, args.orgId)

    const userTeamIds = await getUserTeamIds(ctx, userId)
    if (!every(args.teamIds, (tid) => includes(userTeamIds, tid))) {
      throw new Error('Access denied')
    }

    await verifyTeamsInOrg(ctx, args.teamIds, args.orgId)

    const dashId = await ctx.db.insert('dashboards', {
      name: args.name,
      userId: user._id,
      orgId: args.orgId,
      teamIds: args.teamIds,
      isActive: true,
    })

    await scheduleDomainEvent(ctx, {
      distinctId: userId,
      event: 'dashboard_created',
      properties: {
        dashboard_id: String(dashId),
        org_id: args.orgId,
        team_count: args.teamIds.length,
      },
    })

    return await ctx.db.get(dashId)
  },
})

export const updateForCurrentUser = mutation({
  args: {
    dashboardId: v.string(),
    name: v.optional(v.string()),
    teamIds: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    const userId = user._id as string
    const dash = await findById(ctx, args.dashboardId)
    if (!dash) throw new Error('Dashboard not found')
    if (dash.userId !== userId) throw new Error('Access denied')

    if (args.teamIds !== undefined) {
      const userTeamIds = await getUserTeamIds(ctx, userId)
      if (!every(args.teamIds, (tid) => includes(userTeamIds, tid))) {
        throw new Error('Access denied')
      }
      await verifyTeamsInOrg(ctx, args.teamIds, dash.orgId)
    }

    const patch: Record<string, unknown> = {}
    if (args.name !== undefined) patch.name = args.name
    if (args.teamIds !== undefined) patch.teamIds = args.teamIds

    await ctx.db.patch(dash._id, patch)
    await scheduleDomainEvent(ctx, {
      distinctId: userId,
      event: 'dashboard_updated',
      properties: { dashboard_id: String(dash._id) },
    })
    return await ctx.db.get(dash._id)
  },
})

export const deleteForCurrentUser = mutation({
  args: { dashboardId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    const dash = await findById(ctx, args.dashboardId)
    if (!dash) throw new Error('Dashboard not found')
    if (dash.userId !== (user._id as string)) throw new Error('Access denied')

    await ctx.db.patch(dash._id, { isActive: false })
    await scheduleDomainEvent(ctx, {
      distinctId: user._id as string,
      event: 'dashboard_deleted',
      properties: { dashboard_id: String(dash._id) },
    })
  },
})
