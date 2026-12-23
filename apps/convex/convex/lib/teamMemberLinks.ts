import { compact, filter, map, uniq, uniqBy } from 'lodash'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { getDocById } from './getDocById'

type DbReader = QueryCtx['db']

/** Must match `teamMemberLinksBackfill` completion key. */
export const TEAM_MEMBER_LINKS_MIGRATION_KEY = 'teamMemberLinksBackfill_v1'

export async function isTeamMemberLinksMigrationDone(ctx: { db: DbReader }): Promise<boolean> {
  const row = await ctx.db
    .query('migrationFlags')
    .withIndex('by_key', (q) => q.eq('key', TEAM_MEMBER_LINKS_MIGRATION_KEY))
    .unique()
  return row?.done === true
}

export async function replaceTeamMemberLinksForTeam(
  ctx: MutationCtx,
  teamId: Id<'teams'>,
  memberIds: readonly string[],
  ownerIds: readonly string[],
) {
  const teamIdStr = teamId as string
  const existing = await ctx.db
    .query('teamMemberLinks')
    .withIndex('by_teamId', (q) => q.eq('teamId', teamIdStr))
    .collect()
  for (const row of existing) {
    await ctx.db.delete(row._id)
  }
  const userIds = uniq([...memberIds, ...ownerIds])
  for (const userId of userIds) {
    await ctx.db.insert('teamMemberLinks', { userId, teamId: teamIdStr })
  }
}

export async function removeTeamMemberLinksForTeam(ctx: MutationCtx, teamId: Id<'teams'>) {
  const teamIdStr = teamId as string
  const existing = await ctx.db
    .query('teamMemberLinks')
    .withIndex('by_teamId', (q) => q.eq('teamId', teamIdStr))
    .collect()
  for (const row of existing) {
    await ctx.db.delete(row._id)
  }
}

export async function loadUserIdsForTeam(ctx: { db: DbReader }, teamId: string): Promise<string[]> {
  const links = await ctx.db
    .query('teamMemberLinks')
    .withIndex('by_teamId', (q) => q.eq('teamId', teamId))
    .collect()
  const linkUserIds = compact(map(links, (link) => link.userId))

  if (await isTeamMemberLinksMigrationDone(ctx)) {
    return uniq(linkUserIds)
  }

  const team = await getDocById(ctx, 'teams', teamId)
  const legacyIds = team ? compact([...team.memberIds, ...team.ownerIds]) : []
  return uniq([...linkUserIds, ...legacyIds])
}

export async function loadTeamsForUserId(ctx: { db: DbReader }, userId: string): Promise<Doc<'teams'>[]> {
  const links = await ctx.db
    .query('teamMemberLinks')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .collect()

  const linkedTeams = compact(await Promise.all(map(links, (link) => getDocById(ctx, 'teams', link.teamId))))

  if (await isTeamMemberLinksMigrationDone(ctx)) {
    return uniqBy(linkedTeams, '_id')
  }

  const allTeams = await ctx.db.query('teams').collect()
  const legacyTeams = filter(allTeams, (team) => team.memberIds.includes(userId) || team.ownerIds.includes(userId))
  return uniqBy([...linkedTeams, ...legacyTeams], '_id')
}
