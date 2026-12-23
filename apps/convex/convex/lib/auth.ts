import { ConvexError } from 'convex/values'
import { compact, filter, map } from 'lodash'

import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { loadTeamsForUserId } from './teamMemberLinks'

const findUserByClerkId = async (ctx: QueryCtx, clerkId: string): Promise<Doc<'users'> | null> =>
  await ctx.db
    .query('users')
    .withIndex('by_clerkId', (q) => q.eq('clerkId', clerkId))
    .unique()

/** The signed-in User for a read: null when signed out or not synced yet. */
export const findCurrentUser = async (ctx: QueryCtx): Promise<Doc<'users'> | null> => {
  const identity = await ctx.auth.getUserIdentity()
  return identity ? await findUserByClerkId(ctx, identity.subject) : null
}

export const resolveUser = async (ctx: any): Promise<Doc<'users'>> => {
  const identity = await ctx.auth.getUserIdentity()
  if (!identity) throw new ConvexError('Not authenticated')
  const user = await findUserByClerkId(ctx, identity.subject)
  if (!user) throw new ConvexError('User not found')
  // Account deletion is running (ADR-0015): nothing new may be written for this user.
  if (user.deletionRequestedAt !== undefined) throw new ConvexError('account_deleted')
  return user
}

export const getUserTeamIds = async (ctx: any, userId: string, orgId?: string): Promise<string[]> => {
  const teams = await loadTeamsForUserId(ctx, userId)
  const scoped = orgId ? filter(teams, (team) => team.orgId === orgId) : teams
  return compact(map(scoped, (t) => t._id as string))
}
