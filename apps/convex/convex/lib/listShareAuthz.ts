import { ConvexError } from 'convex/values'
import { includes } from 'lodash'
import type { GenericDatabaseReader } from 'convex/server'
import type { DataModel } from '../_generated/dataModel'
import { getDocById } from './getDocById'

export const isTeamOwner = (userId: string, team: { ownerIds: string[] }): boolean => includes(team.ownerIds, userId)

export const assertTeamOwner = (userId: string, team: { ownerIds: string[] }): void => {
  if (!isTeamOwner(userId, team)) throw new ConvexError('Access denied')
}

export const isTeamMember = (userId: string, team: { memberIds: string[]; ownerIds: string[] }): boolean =>
  includes(team.memberIds, userId) || includes(team.ownerIds, userId)

/** The User can still write Tasks on the List: it is active, and they own it or are a member. */
export const isActiveListMember = (
  userId: string,
  list: { isActive?: boolean; memberIds: string[]; ownerIds: string[] },
): boolean => list.isActive !== false && isTeamMember(userId, list)

export const isUserInOrg = async (
  ctx: { db: GenericDatabaseReader<DataModel> },
  userId: string,
  orgId: string,
): Promise<boolean> => {
  const org = await getDocById(ctx, 'orgs', orgId)
  if (!org) return false
  if (includes(org.ownerIds, userId)) return true

  const orgTeams = await ctx.db
    .query('teams')
    .withIndex('by_orgId', (q) => q.eq('orgId', orgId))
    .collect()

  return orgTeams.some((team) => isTeamMember(userId, team))
}
