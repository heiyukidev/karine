import { ConvexError } from 'convex/values'
import { filter, includes, map, uniq, without } from 'lodash'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { assertAcceptedContactForShare } from './contactAssert'
import { assertTeamOwner, isTeamMember, isTeamOwner, isUserInOrg } from './listShareAuthz'
import { appendListShareHistory } from './listShareHistory'
import { scheduleDomainEvent } from './productAnalytics'
import { replaceTeamMemberLinksForTeam } from './teamMemberLinks'
import { getDocById } from './getDocById'

const findTeamById = async (ctx: QueryCtx | MutationCtx, teamId: string): Promise<Doc<'teams'> | null> => {
  try {
    return await getDocById(ctx, 'teams', teamId)
  } catch {
    return null
  }
}

export const getListShareGrantForUser = async (ctx: QueryCtx | MutationCtx, teamId: Id<'teams'>, userId: string) => {
  return await ctx.db
    .query('listShareGrants')
    .withIndex('by_teamId_userId', (q) => q.eq('teamId', teamId).eq('userId', userId))
    .first()
}

export const revokeListShareGrantForUser = async (
  ctx: MutationCtx,
  team: Doc<'teams'>,
  userId: string,
  actorUserId: string,
  analyticsMetadata: Record<string, string | boolean>,
): Promise<{ removedMembership: boolean }> => {
  const grant = await getListShareGrantForUser(ctx, team._id, userId)
  if (!grant) return { removedMembership: false }

  await ctx.db.delete(grant._id)

  let removedMembership = false
  if (!isTeamOwner(userId, team) && includes(team.memberIds, userId)) {
    const memberIds = without(team.memberIds, userId)
    await ctx.db.patch(team._id, { memberIds })
    await replaceTeamMemberLinksForTeam(ctx, team._id, memberIds, team.ownerIds)
    removedMembership = true
  }

  await scheduleDomainEvent(ctx, {
    distinctId: actorUserId,
    event: 'list_unshared',
    properties: {
      team_id: team._id as string,
      ...analyticsMetadata,
    },
  })

  await appendListShareHistory(ctx, {
    teamId: team._id,
    actorUserId,
    eventType: 'unshare',
    metadata: analyticsMetadata,
  })

  return { removedMembership }
}

export const revokeListShareGrantsForInviteeFromInviter = async (
  ctx: MutationCtx,
  inviterUserId: string,
  inviteeUserId: string,
): Promise<number> => {
  const grants = await ctx.db
    .query('listShareGrants')
    .withIndex('by_userId', (q) => q.eq('userId', inviteeUserId))
    .collect()

  const toRevoke = filter(grants, (grant) => grant.grantedByUserId === inviterUserId)
  let revokedCount = 0

  for (const grant of toRevoke) {
    const team = await ctx.db.get(grant.teamId)
    if (!team) {
      await ctx.db.delete(grant._id)
      revokedCount += 1
      continue
    }

    await revokeListShareGrantForUser(ctx, team, inviteeUserId, inviterUserId, {
      contact_removed: true,
    })
    revokedCount += 1
  }

  return revokedCount
}

export const shareListToContactHandler = async (
  ctx: MutationCtx,
  args: { teamId: string; contactId: Id<'contacts'> },
  user: Doc<'users'>,
): Promise<{ shared: boolean }> => {
  const team = await findTeamById(ctx, args.teamId)
  if (!team) throw new ConvexError('That list is no longer here.')
  assertTeamOwner(user._id as string, team)

  const contact = await assertAcceptedContactForShare(ctx, args.contactId, user._id as string)
  const inviteeUserId = contact.inviteeUserId!

  const inOrg = await isUserInOrg(ctx, inviteeUserId, team.orgId)
  if (!inOrg) throw new ConvexError('Contact must be a member of this organization')

  if (isTeamMember(inviteeUserId, team)) {
    return { shared: false }
  }

  const existingGrant = await getListShareGrantForUser(ctx, team._id, inviteeUserId)
  if (existingGrant) {
    return { shared: false }
  }

  const now = Date.now()
  const memberIds = uniq([...team.memberIds, inviteeUserId])

  await ctx.db.patch(team._id, { memberIds })
  await replaceTeamMemberLinksForTeam(ctx, team._id, memberIds, team.ownerIds)

  await ctx.db.insert('listShareGrants', {
    teamId: team._id,
    userId: inviteeUserId,
    grantedByUserId: user._id as string,
    grantedAt: now,
  })

  await scheduleDomainEvent(ctx, {
    distinctId: user._id as string,
    event: 'list_shared',
    properties: {
      team_id: team._id as string,
      contact_id: contact._id as string,
    },
  })

  await appendListShareHistory(ctx, {
    teamId: team._id,
    actorUserId: user._id as string,
    eventType: 'share',
    metadata: { contact_id: contact._id as string },
  })

  return { shared: true }
}

export const unshareListFromContactHandler = async (
  ctx: MutationCtx,
  args: { teamId: string; contactId: Id<'contacts'> },
  user: Doc<'users'>,
): Promise<{ removedMembership: boolean }> => {
  const team = await findTeamById(ctx, args.teamId)
  if (!team) throw new ConvexError('That list is no longer here.')
  assertTeamOwner(user._id as string, team)

  const contact = await assertAcceptedContactForShare(ctx, args.contactId, user._id as string)
  const inviteeUserId = contact.inviteeUserId!

  return await revokeListShareGrantForUser(ctx, team, inviteeUserId, user._id as string, {
    contact_id: contact._id as string,
  })
}

export const unshareListFromUserHandler = async (
  ctx: MutationCtx,
  args: { teamId: string; userId: string },
  user: Doc<'users'>,
): Promise<{ removedMembership: boolean }> => {
  const team = await findTeamById(ctx, args.teamId)
  if (!team) throw new ConvexError('That list is no longer here.')
  assertTeamOwner(user._id as string, team)

  return await revokeListShareGrantForUser(ctx, team, args.userId, user._id as string, {
    user_id: args.userId,
  })
}

export const getShareStateForListHandler = async (ctx: QueryCtx, args: { teamId: string }, user: Doc<'users'>) => {
  const team = await findTeamById(ctx, args.teamId)
  if (!team) return null

  const isOwner = isTeamOwner(user._id as string, team)
  if (!isOwner) return null

  const grants = await ctx.db
    .query('listShareGrants')
    .withIndex('by_teamId', (q) => q.eq('teamId', team._id))
    .collect()

  return {
    isOwner: true,
    grants: map(grants, (grant) => ({
      _id: grant._id,
      userId: grant.userId,
      grantedAt: grant.grantedAt,
      grantedByUserId: grant.grantedByUserId,
    })),
  }
}

export const listShareHistoryForListHandler = async (ctx: QueryCtx, args: { teamId: string }, user: Doc<'users'>) => {
  const team = await findTeamById(ctx, args.teamId)
  if (!team) throw new ConvexError('Access denied')
  assertTeamOwner(user._id as string, team)

  const rows = await ctx.db
    .query('listShareHistory')
    .withIndex('by_teamId_createdAt', (q) => q.eq('teamId', team._id))
    .collect()

  return map(rows, (row) => ({
    _id: row._id,
    actorUserId: row.actorUserId,
    createdAt: row.createdAt,
    eventType: row.eventType,
    metadata: row.metadata,
  }))
}
