import { v } from 'convex/values'
import { compact, filter, includes, isUndefined, flatMap, map, omitBy, uniqBy } from 'lodash'
import { mutation, query, internalMutation, internalQuery, type MutationCtx } from './_generated/server'
import type { Doc } from './_generated/dataModel'
import { recordTagDeleted, recordWrite } from './lib/activity'
import { getUserTeamIds, resolveUser } from './lib/auth'
import { archiveTagForUser, createTagForUser, deleteTagForUser, patchTagFields, updateTagForUser } from './lib/tagWrite'
import { getDocById } from './lib/getDocById'
import { assertTagInScope, assertTeamInScope, toolScopeValidator } from './lib/toolScope'

export const upsert = internalMutation({
  args: {
    title: v.string(),
    color: v.string(),
    status: v.string(),
    ownerId: v.string(),
    teamId: v.string(),
  },
  handler: async (ctx, args) => {
    const tag = await createTagForUser(ctx, {
      userId: args.ownerId,
      teamId: args.teamId,
      title: args.title,
      color: args.color,
      status: args.status,
      origin: 'internal',
    })
    return tag?._id
  },
})

/** A Tag MCP makes, checked against the caller's scope in the same transaction. */
export const createForUser = internalMutation({
  args: {
    userId: v.string(),
    teamId: v.string(),
    title: v.string(),
    color: v.string(),
    scope: v.optional(toolScopeValidator),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    assertTeamInScope(args.scope, args.teamId)
    const tag = await createTagForUser(ctx, {
      userId: args.userId,
      teamId: args.teamId,
      title: args.title,
      color: args.color,
      status: 'active',
      origin: 'internal',
    })
    return tag ?? null
  },
})

export const getById = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    return await findById(ctx, args.id)
  },
})

export const listByOwnerOrTeam = internalQuery({
  args: {
    ownerId: v.optional(v.string()),
    fallbackOwnerId: v.optional(v.string()),
    teamId: v.optional(v.string()),
    title: v.optional(v.string()),
    status: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let all
    if (args.teamId) {
      all = await ctx.db
        .query('tags')
        .withIndex('by_teamId', (q) => q.eq('teamId', args.teamId!))
        .collect()
    } else if (args.ownerId) {
      const ownerIds = compact([args.ownerId, args.fallbackOwnerId])
      const resultSets = await Promise.all(
        map(ownerIds, (oid) =>
          ctx.db
            .query('tags')
            .withIndex('by_ownerId', (q) => q.eq('ownerId', oid))
            .collect(),
        ),
      )
      all = uniqBy(resultSets.flat(), '_id')
    } else {
      return []
    }

    return filter(all, (tag) => {
      if (tag.status === 'deleted') return false
      if (args.status && tag.status !== args.status) return false
      if (args.title && !includes(tag.title.toLowerCase(), args.title.toLowerCase())) return false
      return true
    })
  },
})

export const getByTitleAndTeam = internalQuery({
  args: {
    title: v.string(),
    teamId: v.string(),
  },
  handler: async (ctx, args) => {
    const tags = await ctx.db
      .query('tags')
      .withIndex('by_teamId', (q) => q.eq('teamId', args.teamId))
      .collect()

    return tags.find((t) => t.title.toLowerCase() === args.title.toLowerCase()) ?? null
  },
})

export const update = internalMutation({
  args: {
    id: v.string(),
    title: v.optional(v.string()),
    color: v.optional(v.string()),
    status: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return patchTagFields(
      ctx,
      args.id,
      omitBy({ title: args.title, color: args.color, status: args.status }, isUndefined),
    )
  },
})

const findById = async (ctx: any, id: string) => {
  try {
    return await getDocById(ctx, 'tags', id)
  } catch {
    return null
  }
}

export const listForCurrentUser = query({
  args: {
    title: v.optional(v.string()),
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

    const teamIds = await getUserTeamIds(ctx, user._id)
    const tagsByTeam = await Promise.all(
      map(teamIds, (teamId) =>
        ctx.db
          .query('tags')
          .withIndex('by_teamId', (q: any) => q.eq('teamId', teamId))
          .collect(),
      ),
    )
    const all = flatMap(tagsByTeam)

    return filter(all, (tag) => {
      if (tag.status === 'deleted') return false
      if (args.status && tag.status !== args.status) return false
      if (args.title && !includes(tag.title.toLowerCase(), args.title.toLowerCase())) return false
      return true
    })
  },
})

export const getForCurrentUser = query({
  args: { tagId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return null

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) return null

    const tag = await findById(ctx, args.tagId)
    if (!tag) return null

    const teamIds = await getUserTeamIds(ctx, user._id)
    if (!includes(teamIds, tag.teamId)) return null

    return tag
  },
})

/** A tag write the User clicked, recorded in Activity as the MCP tool that makes the same write. */
const clickTagWrite = <T>(
  ctx: MutationCtx,
  user: Doc<'users'>,
  toolName: string,
  args: object,
  run: () => Promise<T>,
) => recordWrite(ctx, { userId: user._id, actor: { kind: 'you' }, toolName, toolArgs: { ...args } }, run)

export const createForCurrentUser = mutation({
  args: {
    teamId: v.string(),
    title: v.string(),
    color: v.optional(v.string()),
    createId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return clickTagWrite(ctx, user, 'create_tag', args, () =>
      createTagForUser(ctx, {
        userId: user._id as string,
        teamId: args.teamId,
        title: args.title,
        color: args.color,
        createId: args.createId,
        origin: 'clerk',
      }),
    )
  },
})

export const updateForCurrentUser = mutation({
  args: {
    tagId: v.string(),
    title: v.optional(v.string()),
    color: v.optional(v.string()),
    status: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return clickTagWrite(ctx, user, 'update_tag', args, () =>
      updateTagForUser(ctx, {
        userId: user._id as string,
        tagId: args.tagId,
        title: args.title,
        color: args.color,
        status: args.status,
      }),
    )
  },
})

export const archiveForCurrentUser = mutation({
  args: { tagId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    await clickTagWrite(ctx, user, 'archive_tag', args, () =>
      archiveTagForUser(ctx, { userId: user._id as string, tagId: args.tagId }),
    )
  },
})

export const deleteForCurrentUser = mutation({
  args: { tagId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return recordTagDeleted(ctx, { userId: user._id, actor: { kind: 'you' }, tagId: args.tagId }, () =>
      deleteTagForUser(ctx, { userId: user._id as string, tagId: args.tagId }),
    )
  },
})

export const updateForUser = internalMutation({
  args: {
    userId: v.id('users'),
    tagId: v.string(),
    scope: v.optional(toolScopeValidator),
    title: v.optional(v.string()),
    color: v.optional(v.string()),
    status: v.optional(v.string()),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await assertTagInScope(ctx, args.scope, args.tagId)
    return updateTagForUser(ctx, {
      userId: args.userId as string,
      tagId: args.tagId,
      title: args.title,
      color: args.color,
      status: args.status,
    })
  },
})

export const archiveForUser = internalMutation({
  args: {
    userId: v.id('users'),
    tagId: v.string(),
    scope: v.optional(toolScopeValidator),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await assertTagInScope(ctx, args.scope, args.tagId)
    return archiveTagForUser(ctx, { userId: args.userId as string, tagId: args.tagId })
  },
})

export const deleteForUser = internalMutation({
  args: {
    userId: v.id('users'),
    tagId: v.string(),
    scope: v.optional(toolScopeValidator),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await assertTagInScope(ctx, args.scope, args.tagId)
    return deleteTagForUser(ctx, { userId: args.userId as string, tagId: args.tagId })
  },
})
