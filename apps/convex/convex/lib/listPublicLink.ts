import { ConvexError } from 'convex/values'
import { map } from 'lodash'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { generateInviteToken } from './contactTokens'
import { assertTeamOwner } from './listShareAuthz'
import { scheduleDomainEvent } from './productAnalytics'
import { canonicalTaskSort } from './taskDoc'
import { buildPublicListUrl, toPublicTaskView, type PublicTaskView } from './taskPublicLink'
import { getDocById } from './getDocById'

export const clearTeamPublicLinkPatch = (): { isPublic: false; publicToken: undefined } => ({
  isPublic: false,
  publicToken: undefined,
})

export type PublicListView = {
  name: string
  tasks: PublicTaskView[]
}

const findTeamById = async (ctx: QueryCtx | MutationCtx, teamId: string): Promise<Doc<'teams'> | null> => {
  try {
    return await getDocById(ctx, 'teams', teamId)
  } catch {
    return null
  }
}

const mintUniquePublicToken = async (ctx: MutationCtx): Promise<string> => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const token = generateInviteToken()
    const existing = await ctx.db
      .query('teams')
      .withIndex('by_publicToken', (q) => q.eq('publicToken', token))
      .first()
    if (!existing) return token
  }
  throw new Error('Failed to mint public link token')
}

export const getPublicListByTokenHandler = async (ctx: QueryCtx, token: string): Promise<PublicListView | null> => {
  const trimmed = token.trim()
  if (trimmed.length === 0) return null

  const team = await ctx.db
    .query('teams')
    .withIndex('by_publicToken', (q) => q.eq('publicToken', trimmed))
    .first()

  if (!team || team.isPublic !== true || !team.publicToken || team.isActive === false) return null

  const tasks = await ctx.db
    .query('tasks')
    .withIndex('by_teamId', (q) => q.eq('teamId', team._id as string))
    .collect()

  const activeOriginTasks = canonicalTaskSort(tasks.filter((task) => task.status === 'active'))
  const publicTasks = await Promise.all(map(activeOriginTasks, (task) => toPublicTaskView(ctx, task)))

  return {
    name: team.name,
    tasks: publicTasks,
  }
}

export const setListPublicLinkHandler = async (
  ctx: MutationCtx,
  args: { teamId: string; isPublic: boolean },
  user: Doc<'users'>,
): Promise<{ isPublic: boolean; publicUrl: string | null }> => {
  const team = await findTeamById(ctx, args.teamId)
  if (!team) throw new ConvexError('That list is no longer here.')
  assertTeamOwner(user._id as string, team)

  if (args.isPublic) {
    if (team.isPublic === true && team.publicToken) {
      return {
        isPublic: true,
        publicUrl: buildPublicListUrl(team.publicToken),
      }
    }

    const publicToken = await mintUniquePublicToken(ctx)
    await ctx.db.patch(team._id, {
      isPublic: true,
      publicToken,
    })

    await scheduleDomainEvent(ctx, {
      distinctId: user._id as string,
      event: 'list_public_link_updated',
      properties: {
        team_id: team._id as string,
        is_public: true,
      },
    })

    return {
      isPublic: true,
      publicUrl: buildPublicListUrl(publicToken),
    }
  }

  await ctx.db.patch(team._id, {
    isPublic: false,
    publicToken: undefined,
  })

  await scheduleDomainEvent(ctx, {
    distinctId: user._id as string,
    event: 'list_public_link_updated',
    properties: {
      team_id: team._id as string,
      is_public: false,
    },
  })

  return {
    isPublic: false,
    publicUrl: null,
  }
}
