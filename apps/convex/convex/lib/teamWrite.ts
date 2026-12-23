import { assign, filter, find, includes, keys, some, toLower, trim } from 'lodash'
import { canChangeListKind, listKindOf, type ListKind } from '@karine/task-logic/list-kind'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { clearTeamPublicLinkPatch } from './listPublicLink'
import { scheduleDomainEvent } from './productAnalytics'
import { removeTeamMemberLinksForTeam, replaceTeamMemberLinksForTeam } from './teamMemberLinks'
import { getDocById } from './getDocById'

export async function assertUserCanActInOrg(ctx: MutationCtx, userId: string, org: Doc<'orgs'>): Promise<void> {
  if (includes(org.ownerIds, userId)) return
  const orgTeams = await ctx.db
    .query('teams')
    .withIndex('by_orgId', (idx) => idx.eq('orgId', org._id))
    .collect()
  const isMember = some(orgTeams, (team) => userBelongsToTeam(team, userId))
  if (!isMember) throw new Error('Access denied')
}

function userBelongsToTeam(team: Doc<'teams'>, userId: string): boolean {
  return includes(team.memberIds, userId) || includes(team.ownerIds, userId)
}

const findTeamByCreateId = async (
  ctx: MutationCtx,
  orgId: string,
  userId: string,
  createId: string | undefined,
): Promise<Doc<'teams'> | null> => {
  const id = trim(createId ?? '')
  if (id === '') return null
  const matches = await ctx.db
    .query('teams')
    .withIndex('by_orgId_and_createId', (q) => q.eq('orgId', orgId).eq('createId', id))
    .collect()
  return find(matches, (team) => userBelongsToTeam(team, userId)) ?? null
}

export async function createPersonalInboxForUser(ctx: MutationCtx, userId: string): Promise<Id<'teams'>> {
  const orgId = await ctx.db.insert('orgs', { name: 'Personal', ownerIds: [userId], isActive: true })
  const teamId = await ctx.db.insert('teams', {
    name: 'Inbox',
    orgId: orgId as string,
    ownerIds: [userId],
    memberIds: [userId],
    isActive: true,
    isDeletable: false,
  })
  await replaceTeamMemberLinksForTeam(ctx, teamId, [userId], [userId])
  return teamId
}

export async function createTeamForUser(
  ctx: MutationCtx,
  args: {
    userId: string
    orgId: string
    name: string
    pictureUrl?: string
    createId?: string
    /**
     * `mcp` for an agent's create (MCP `create_team`): an active List of the User's in the Org with this name is reused,
     * and `team_created` says where it came from.
     */
    origin?: 'mcp'
  },
): Promise<Doc<'teams'> | null> {
  let org: Doc<'orgs'> | null = null
  try {
    org = await getDocById(ctx, 'orgs', args.orgId)
  } catch {
    org = null
  }
  if (!org) throw new Error('Org not found')
  const resolvedOrg = org

  await assertUserCanActInOrg(ctx, args.userId, resolvedOrg)

  const rememberedCreateId = trim(args.createId ?? '')
  const byCreateId = await findTeamByCreateId(ctx, resolvedOrg._id as string, args.userId, rememberedCreateId)
  if (byCreateId) return byCreateId

  const isMcp = args.origin === 'mcp'
  const name = isMcp ? trim(args.name) : args.name
  if (isMcp) {
    if (name === '') throw new Error('name is required')
    const activeOrgTeams = filter(
      await ctx.db
        .query('teams')
        .withIndex('by_orgId', (idx) => idx.eq('orgId', resolvedOrg._id))
        .collect(),
      (team) => team.isActive === true && userBelongsToTeam(team, args.userId),
    )
    const existing = find(activeOrgTeams, (team) => toLower(trim(team.name)) === toLower(name))
    if (existing) return existing
  }

  const teamId = await ctx.db.insert(
    'teams',
    assign(
      {
        name,
        orgId: resolvedOrg._id,
        memberIds: [args.userId],
        ownerIds: [args.userId],
        isActive: true,
        isDeletable: true,
      },
      args.pictureUrl !== undefined ? { pictureUrl: args.pictureUrl } : {},
      rememberedCreateId !== '' ? { createId: rememberedCreateId } : {},
    ),
  )
  await replaceTeamMemberLinksForTeam(ctx, teamId, [args.userId], [args.userId])

  await scheduleDomainEvent(ctx, {
    distinctId: args.userId,
    event: 'team_created',
    properties: isMcp
      ? { team_id: String(teamId), org_id: String(resolvedOrg._id), origin: 'mcp' }
      : { team_id: String(teamId), org_id: String(resolvedOrg._id) },
  })

  return await ctx.db.get(teamId)
}

async function loadTeamAndOrg(ctx: MutationCtx, teamId: string): Promise<{ team: Doc<'teams'>; org: Doc<'orgs'> }> {
  let team: Doc<'teams'> | null = null
  try {
    team = await getDocById(ctx, 'teams', teamId)
  } catch {
    team = null
  }
  if (!team) throw new Error('Team not found')

  let org: Doc<'orgs'> | null = null
  try {
    org = await getDocById(ctx, 'orgs', team.orgId)
  } catch {
    org = null
  }
  if (!org) throw new Error('Org not found')
  return { team, org }
}

export async function archiveTeamForUser(
  ctx: MutationCtx,
  args: { userId: string; teamId: string },
): Promise<Doc<'teams'> | null> {
  const { team, org } = await loadTeamAndOrg(ctx, args.teamId)
  await assertUserCanActInOrg(ctx, args.userId, org)
  if (!includes(team.ownerIds, args.userId)) throw new Error('Access denied')
  if (team.isDeletable === false) throw new Error('Cannot archive the default team')

  await ctx.db.patch(team._id, { isActive: false, ...clearTeamPublicLinkPatch() })
  await scheduleDomainEvent(ctx, {
    distinctId: args.userId,
    event: 'team_archived',
    properties: { team_id: String(team._id) },
  })
  return await ctx.db.get(team._id)
}

export async function unarchiveTeamForUser(
  ctx: MutationCtx,
  args: { userId: string; teamId: string },
): Promise<Doc<'teams'> | null> {
  const { team, org } = await loadTeamAndOrg(ctx, args.teamId)
  await assertUserCanActInOrg(ctx, args.userId, org)
  if (!includes(team.ownerIds, args.userId)) throw new Error('Access denied')

  await ctx.db.patch(team._id, { isActive: true })
  await scheduleDomainEvent(ctx, {
    distinctId: args.userId,
    event: 'team_unarchived',
    properties: { team_id: String(team._id) },
  })
  return await ctx.db.get(team._id)
}

export async function renameTeamForUser(
  ctx: MutationCtx,
  args: { userId: string; teamId: string; name?: string; pictureUrl?: string; kind?: ListKind },
): Promise<Doc<'teams'> | null> {
  const { team } = await loadTeamAndOrg(ctx, args.teamId)
  if (!includes(team.ownerIds, args.userId)) throw new Error('Access denied')

  const patch: Record<string, unknown> = {}
  if (args.name !== undefined) patch.name = args.name
  if (args.pictureUrl !== undefined) patch.pictureUrl = args.pictureUrl
  if (args.kind !== undefined && args.kind !== listKindOf(team)) {
    if (!canChangeListKind(team, args.userId)) throw new Error('The Inbox is always a tasks List')
    patch.kind = args.kind
  }
  if (keys(patch).length === 0) return team

  await ctx.db.patch(team._id, patch)
  await scheduleDomainEvent(ctx, {
    distinctId: args.userId,
    event: 'team_updated',
    properties: { team_id: String(team._id) },
  })
  return await ctx.db.get(team._id)
}

export async function deleteTeamForUser(ctx: MutationCtx, args: { userId: string; teamId: string }): Promise<null> {
  const { team } = await loadTeamAndOrg(ctx, args.teamId)
  if (!includes(team.ownerIds, args.userId)) throw new Error('Access denied')
  if (team.isDeletable === false) throw new Error('Cannot delete the default team')

  await removeTeamMemberLinksForTeam(ctx, team._id)
  await ctx.db.delete(team._id)
  await scheduleDomainEvent(ctx, {
    distinctId: args.userId,
    event: 'team_deleted',
    properties: { team_id: String(team._id) },
  })
  return null
}
