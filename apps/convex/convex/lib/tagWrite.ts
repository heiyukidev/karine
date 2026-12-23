import { assign, find, flatMap, includes, isUndefined, map, omitBy, toLower, trim } from 'lodash'
import { DEFAULT_TAG_COLOR } from '@karine/task-logic/title-tags'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { getUserTeamIds } from './auth'
import { scheduleDomainEvent } from './productAnalytics'
import { getDocById } from './getDocById'

type TagPatchFields = {
  title?: string
  color?: string
  status?: string
}

async function loadTag(ctx: MutationCtx, tagId: string): Promise<Doc<'tags'>> {
  let tag: Doc<'tags'> | null = null
  try {
    tag = await getDocById(ctx, 'tags', tagId)
  } catch {
    tag = null
  }
  if (!tag) throw new Error('Tag not found')
  return tag
}

async function assertUserOwnsTagInTeam(ctx: MutationCtx, userId: string, tag: Doc<'tags'>): Promise<void> {
  if (tag.ownerId !== userId) throw new Error('Access denied')
  const teamIds = await getUserTeamIds(ctx, userId)
  if (!includes(teamIds, tag.teamId)) throw new Error('Access denied')
}

async function applyTagPatch(ctx: MutationCtx, tag: Doc<'tags'>, fields: TagPatchFields): Promise<Doc<'tags'> | null> {
  const patch = omitBy(fields, isUndefined)
  await ctx.db.patch(tag._id, patch)
  return await ctx.db.get(tag._id)
}

export async function patchTagFields(
  ctx: MutationCtx,
  tagId: string,
  fields: TagPatchFields,
): Promise<Doc<'tags'> | null> {
  let tag: Doc<'tags'> | null = null
  try {
    tag = await getDocById(ctx, 'tags', tagId)
  } catch {
    tag = null
  }
  if (!tag) return null
  return applyTagPatch(ctx, tag, fields)
}

const findTagByCreateId = async (
  ctx: MutationCtx,
  ownerId: string,
  createId: string | undefined,
): Promise<Doc<'tags'> | null> => {
  const id = trim(createId ?? '')
  if (id === '') return null
  return await ctx.db
    .query('tags')
    .withIndex('by_ownerId_and_createId', (q) => q.eq('ownerId', ownerId).eq('createId', id))
    .first()
}

const findUsableTagByTitle = async (ctx: MutationCtx, userId: string, title: string): Promise<Doc<'tags'> | null> => {
  const needle = toLower(trim(title))
  if (needle === '') return null
  const teamIds = await getUserTeamIds(ctx, userId)
  const tagsByTeam = await Promise.all(
    map(teamIds, (teamId) =>
      ctx.db
        .query('tags')
        .withIndex('by_teamId', (q) => q.eq('teamId', teamId))
        .collect(),
    ),
  )
  return find(flatMap(tagsByTeam), (tag) => tag.status === 'active' && toLower(trim(tag.title)) === needle) ?? null
}

export async function createTagForUser(
  ctx: MutationCtx,
  args: {
    userId: string
    teamId: string
    title: string
    color?: string
    status?: string
    createId?: string
    origin: 'clerk' | 'internal'
  },
): Promise<Doc<'tags'> | null> {
  const isClerk = args.origin === 'clerk'
  if (isClerk) {
    const teamIds = await getUserTeamIds(ctx, args.userId)
    if (!includes(teamIds, args.teamId)) throw new Error('Access denied')
  }

  const rememberedCreateId = trim(args.createId ?? '')
  const byCreateId = await findTagByCreateId(ctx, args.userId, rememberedCreateId)
  if (byCreateId) return byCreateId

  if (isClerk) {
    const byTitle = await findUsableTagByTitle(ctx, args.userId, args.title)
    if (byTitle) return byTitle
  }

  const tagId = await ctx.db.insert(
    'tags',
    assign(
      {
        title: args.title,
        color: args.color ?? DEFAULT_TAG_COLOR,
        status: isClerk ? 'active' : (args.status ?? 'active'),
        ownerId: args.userId,
        teamId: args.teamId,
      },
      rememberedCreateId !== '' ? { createId: rememberedCreateId } : {},
    ),
  )

  await scheduleDomainEvent(ctx, {
    distinctId: args.userId,
    event: isClerk ? 'tag_created' : 'tag_upserted_internal',
    properties: { tag_id: String(tagId), team_id: args.teamId },
  })

  return await ctx.db.get(tagId)
}

export async function updateTagForUser(
  ctx: MutationCtx,
  args: { userId: string; tagId: string; title?: string; color?: string; status?: string },
): Promise<Doc<'tags'> | null> {
  const tag = await loadTag(ctx, args.tagId)
  await assertUserOwnsTagInTeam(ctx, args.userId, tag)
  const next = await applyTagPatch(ctx, tag, {
    title: args.title,
    color: args.color,
    status: args.status,
  })
  await scheduleDomainEvent(ctx, {
    distinctId: args.userId,
    event: 'tag_updated',
    properties: { tag_id: String(tag._id), team_id: tag.teamId },
  })
  return next
}

export async function archiveTagForUser(
  ctx: MutationCtx,
  args: { userId: string; tagId: string },
): Promise<Doc<'tags'> | null> {
  const tag = await loadTag(ctx, args.tagId)
  await assertUserOwnsTagInTeam(ctx, args.userId, tag)
  const next = await applyTagPatch(ctx, tag, { status: 'archived' })
  await scheduleDomainEvent(ctx, {
    distinctId: args.userId,
    event: 'tag_archived',
    properties: { tag_id: String(tag._id), team_id: tag.teamId },
  })
  return next
}

export async function deleteTagForUser(
  ctx: MutationCtx,
  args: { userId: string; tagId: string },
): Promise<Doc<'tags'> | null> {
  const tag = await loadTag(ctx, args.tagId)
  await assertUserOwnsTagInTeam(ctx, args.userId, tag)
  const next = await applyTagPatch(ctx, tag, { status: 'deleted' })
  await scheduleDomainEvent(ctx, {
    distinctId: args.userId,
    event: 'tag_deleted',
    properties: { tag_id: String(tag._id), team_id: tag.teamId },
  })
  return next
}
