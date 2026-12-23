import { compact, filter, flatten, head, map, uniq } from 'lodash'
import { ConvexError, v } from 'convex/values'
import { mutation, query, internalMutation, internalQuery } from './_generated/server'
import type { Doc } from './_generated/dataModel'
import {
  loadTeamsForUserId,
  replaceTeamMemberLinksForTeam,
  removeTeamMemberLinksForTeam,
  isTeamMemberLinksMigrationDone,
} from './lib/teamMemberLinks'
import {
  archiveTeamForUser,
  createTeamForUser,
  deleteTeamForUser,
  renameTeamForUser,
  unarchiveTeamForUser,
} from './lib/teamWrite'
import { scheduleDomainEvent } from './lib/productAnalytics'
import { clearTeamPublicLinkPatch } from './lib/listPublicLink'
import { getDocById } from './lib/getDocById'
import { recordWrite } from './lib/activity'
import { assertTeamInScope, toolScopeValidator } from './lib/toolScope'

export const upsert = internalMutation({
  args: {
    name: v.string(),
    orgId: v.string(),
    memberIds: v.array(v.string()),
    ownerIds: v.array(v.string()),
    isActive: v.optional(v.boolean()),
    isDeletable: v.optional(v.boolean()),
    pictureUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teamId = await ctx.db.insert('teams', {
      name: args.name,
      orgId: args.orgId,
      memberIds: args.memberIds,
      ownerIds: args.ownerIds,
      isActive: args.isActive ?? true,
      isDeletable: args.isDeletable ?? true,
      pictureUrl: args.pictureUrl,
    })
    await replaceTeamMemberLinksForTeam(ctx, teamId, args.memberIds, args.ownerIds)
    const firstOwner = args.ownerIds[0]
    if (firstOwner) {
      await scheduleDomainEvent(ctx, {
        distinctId: firstOwner,
        event: 'team_upserted_internal',
        properties: { team_id: String(teamId), org_id: String(args.orgId) },
      })
    }
    return teamId
  },
})

export const getById = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, args): Promise<Doc<'teams'> | null> => {
    try {
      return await getDocById(ctx, 'teams', args.id)
    } catch {
      return null
    }
  },
})

export const listByMemberIds = internalQuery({
  args: {
    memberId: v.string(),
    fallbackMemberId: v.optional(v.string()),
    orgId: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
    isOwner: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const candidateIds = [args.memberId]
    if (args.fallbackMemberId) candidateIds.push(args.fallbackMemberId)

    let all: Doc<'teams'>[]
    if (args.orgId) {
      const q = ctx.db.query('teams').withIndex('by_orgId', (idx) => idx.eq('orgId', args.orgId!))
      all = await q.collect()
    } else if (await isTeamMemberLinksMigrationDone(ctx)) {
      const teamIds = uniq(
        flatten(
          await Promise.all(
            map(candidateIds, async (uid) => {
              const rows = await ctx.db
                .query('teamMemberLinks')
                .withIndex('by_userId', (q) => q.eq('userId', uid))
                .collect()
              return map(rows, (r) => r.teamId)
            }),
          ),
        ),
      )
      all = compact(await Promise.all(map(teamIds, (tid) => getDocById(ctx, 'teams', tid))))
    } else {
      all = await ctx.db.query('teams').collect()
    }

    return filter(all, (team) => {
      const matchesAny = (arr: string[]) => candidateIds.some((id) => arr.includes(id))
      if (args.isOwner) {
        if (!matchesAny(team.ownerIds)) return false
      } else {
        if (!matchesAny(team.memberIds) && !matchesAny(team.ownerIds)) return false
      }
      if (args.isActive !== undefined && team.isActive !== args.isActive) return false
      return true
    })
  },
})

export const listForCurrentUser = query({
  args: {
    orgId: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
    isOwner: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return []

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()

    if (!user) return []

    const userId = user._id as string

    let all = await loadTeamsForUserId(ctx, userId)
    if (args.orgId) {
      all = filter(all, (team) => team.orgId === args.orgId)
    }

    return filter(all, (team) => {
      if (args.isOwner) {
        if (!team.ownerIds.includes(userId)) return false
      }
      if (args.isActive !== undefined && team.isActive !== args.isActive) return false
      return true
    })
  },
})

export const update = internalMutation({
  args: {
    id: v.string(),
    name: v.optional(v.string()),
    pictureUrl: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
    memberIds: v.optional(v.array(v.string())),
    ownerIds: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    let existing = null
    try {
      existing = await getDocById(ctx, 'teams', args.id)
    } catch {}
    if (!existing) return null

    const patch: Record<string, unknown> = {}
    if (args.name !== undefined) patch.name = args.name
    if (args.pictureUrl !== undefined) patch.pictureUrl = args.pictureUrl
    if (args.isActive !== undefined) {
      patch.isActive = args.isActive
      if (args.isActive === false) {
        Object.assign(patch, clearTeamPublicLinkPatch())
      }
    }
    if (args.memberIds !== undefined) patch.memberIds = args.memberIds
    if (args.ownerIds !== undefined) patch.ownerIds = args.ownerIds

    await ctx.db.patch(existing._id, patch)
    const updated = await ctx.db.get(existing._id)
    if (updated) {
      await replaceTeamMemberLinksForTeam(ctx, updated._id, updated.memberIds, updated.ownerIds)
    }
    const actorId = head((updated ?? existing).ownerIds)
    if (actorId) {
      await scheduleDomainEvent(ctx, {
        distinctId: actorId,
        event: 'team_updated_internal',
        properties: { team_id: String(existing._id) },
      })
    }
    return existing._id
  },
})

export const archive = internalMutation({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    let existing = null
    try {
      existing = await getDocById(ctx, 'teams', args.id)
    } catch {}
    if (!existing) return null

    await ctx.db.patch(existing._id, { isActive: false, ...clearTeamPublicLinkPatch() })
    const actorId = head(existing.ownerIds)
    if (actorId) {
      await scheduleDomainEvent(ctx, {
        distinctId: actorId,
        event: 'team_archived_internal',
        properties: { team_id: String(existing._id) },
      })
    }
    return existing._id
  },
})

export const remove = internalMutation({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    let existing = null
    try {
      existing = await getDocById(ctx, 'teams', args.id)
    } catch {}
    if (!existing) return null

    await removeTeamMemberLinksForTeam(ctx, existing._id)
    await ctx.db.delete(existing._id)
    const actorId = head(existing.ownerIds)
    if (actorId) {
      await scheduleDomainEvent(ctx, {
        distinctId: actorId,
        event: 'team_removed_internal',
        properties: { team_id: String(existing._id) },
      })
    }
    return existing._id
  },
})

/** MCP `create_team`: an active List of the User's in the Org with the same name is reused, not doubled. */
export const createForMcp = internalMutation({
  args: { userId: v.string(), orgId: v.string(), name: v.string() },
  handler: async (ctx, args) =>
    createTeamForUser(ctx, { userId: args.userId, orgId: args.orgId, name: args.name, origin: 'mcp' }),
})

export const createForCurrentUser = mutation({
  args: {
    name: v.string(),
    orgId: v.string(),
    pictureUrl: v.optional(v.string()),
    createId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) throw new ConvexError('Not authenticated')

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) throw new ConvexError('User not found')

    return recordWrite(
      ctx,
      { userId: user._id, actor: { kind: 'you' }, toolName: 'create_team', toolArgs: { ...args } },
      () =>
        createTeamForUser(ctx, {
          userId: user._id as string,
          orgId: args.orgId,
          name: args.name,
          pictureUrl: args.pictureUrl,
          createId: args.createId,
        }),
    )
  },
})

export const updateForCurrentUser = mutation({
  args: {
    teamId: v.string(),
    name: v.optional(v.string()),
    pictureUrl: v.optional(v.string()),
    kind: v.optional(v.union(v.literal('tasks'), v.literal('collection'))),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) throw new ConvexError('Not authenticated')

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) throw new ConvexError('User not found')

    return recordWrite(
      ctx,
      { userId: user._id, actor: { kind: 'you' }, toolName: 'update_team', toolArgs: { ...args } },
      () =>
        renameTeamForUser(ctx, {
          userId: user._id as string,
          teamId: args.teamId,
          name: args.name,
          pictureUrl: args.pictureUrl,
          kind: args.kind,
        }),
    )
  },
})

export const deleteForCurrentUser = mutation({
  args: { teamId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) throw new ConvexError('Not authenticated')

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) throw new ConvexError('User not found')

    return deleteTeamForUser(ctx, { userId: user._id as string, teamId: args.teamId })
  },
})

export const archiveForCurrentUser = mutation({
  args: { teamId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) throw new ConvexError('Not authenticated')

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) throw new ConvexError('User not found')

    return recordWrite(
      ctx,
      { userId: user._id, actor: { kind: 'you' }, toolName: 'archive_team', toolArgs: { ...args } },
      () => archiveTeamForUser(ctx, { userId: user._id as string, teamId: args.teamId }),
    )
  },
})

export const unarchiveForCurrentUser = mutation({
  args: { teamId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) throw new ConvexError('Not authenticated')

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) throw new ConvexError('User not found')

    return recordWrite(
      ctx,
      { userId: user._id, actor: { kind: 'you' }, toolName: 'unarchive_team', toolArgs: { ...args } },
      () => unarchiveTeamForUser(ctx, { userId: user._id as string, teamId: args.teamId }),
    )
  },
})

export const renameForUser = internalMutation({
  args: {
    userId: v.id('users'),
    teamId: v.string(),
    scope: v.optional(toolScopeValidator),
    name: v.string(),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    assertTeamInScope(args.scope, args.teamId)
    return renameTeamForUser(ctx, {
      userId: args.userId as string,
      teamId: args.teamId,
      name: args.name,
    })
  },
})

export const archiveForUser = internalMutation({
  args: {
    userId: v.id('users'),
    teamId: v.string(),
    scope: v.optional(toolScopeValidator),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    assertTeamInScope(args.scope, args.teamId)
    return archiveTeamForUser(ctx, { userId: args.userId as string, teamId: args.teamId })
  },
})

export const unarchiveForUser = internalMutation({
  args: {
    userId: v.id('users'),
    teamId: v.string(),
    scope: v.optional(toolScopeValidator),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    assertTeamInScope(args.scope, args.teamId)
    return unarchiveTeamForUser(ctx, { userId: args.userId as string, teamId: args.teamId })
  },
})

export const deleteForUser = internalMutation({
  args: {
    userId: v.id('users'),
    teamId: v.string(),
    scope: v.optional(toolScopeValidator),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    assertTeamInScope(args.scope, args.teamId)
    return deleteTeamForUser(ctx, { userId: args.userId as string, teamId: args.teamId })
  },
})
