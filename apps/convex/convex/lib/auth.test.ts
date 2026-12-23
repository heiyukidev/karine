// @vitest-environment edge-runtime
import { describe, expect, it } from 'vitest'
import { compact, filter, includes, map } from 'lodash'
import type { QueryCtx } from '../_generated/server'
import { loadTeamsForUserId } from './teamMemberLinks'
import { getUserTeamIds } from './auth'
import { teamAccessBackend } from './teamAccess.fixture.test'

const linkOnlyMembershipFixture = async () => {
  const userId = 'user_1'
  const orgId = 'org_1'
  const { t, teamId } = await teamAccessBackend({
    teams: {
      team_a: { orgId, name: 'Team A' },
      team_other_org: { orgId: 'org_2', name: 'Other org team' },
    },
    links: [
      { userId, team: 'team_a' },
      { userId, team: 'team_other_org' },
    ],
  })
  return { userId, orgId, t, teamId }
}

describe('getUserTeamIds', () => {
  it('tasks list path: link-only membership yields non-empty allowedTeamIds for org scope', async () => {
    const { userId, orgId, t, teamId } = await linkOnlyMembershipFixture()

    await expect(t.run(async (ctx) => await getUserTeamIds(ctx, userId))).resolves.toEqual([
      teamId('team_a'),
      teamId('team_other_org'),
    ])
    const allowedTeamIds = await t.run(async (ctx) => await getUserTeamIds(ctx, userId, orgId))
    expect(allowedTeamIds).toEqual([teamId('team_a')])
    expect(allowedTeamIds.length).toBeGreaterThan(0)
  })
})

describe('listForCurrentUser orgId membership', () => {
  it('returns link-only team after org filter (loadTeamsForUserId seam)', async () => {
    const { userId, orgId, t, teamId } = await linkOnlyMembershipFixture()

    const allTeams = await t.run(async (ctx) => await loadTeamsForUserId(ctx, userId))
    const orgTeams = filter(allTeams, (team) => team.orgId === orgId)

    expect(map(orgTeams, '_id')).toEqual([teamId('team_a')])
    expect(orgTeams[0]?.name).toBe('Team A')
  })
})

const legacyMemberIdsTeamIds = async (ctx: QueryCtx, userId: string) =>
  compact(
    map(
      filter(
        await ctx.db.query('teams').collect(),
        (team) => includes(team.memberIds, userId) || includes(team.ownerIds, userId),
      ),
      '_id',
    ),
  )

describe('tags membership seam', () => {
  it('link-only membership: auth getUserTeamIds finds team, legacy memberIds scan does not', async () => {
    const { userId, t, teamId } = await linkOnlyMembershipFixture()

    await expect(t.run(async (ctx) => await getUserTeamIds(ctx, userId))).resolves.toEqual([
      teamId('team_a'),
      teamId('team_other_org'),
    ])
    await expect(t.run(async (ctx) => await legacyMemberIdsTeamIds(ctx, userId))).resolves.toEqual([])
  })

  it('tag list filter: teams from getUserTeamIds include team with tags', async () => {
    const { userId, t, teamId } = await linkOnlyMembershipFixture()
    const tags = [
      { _id: 'tag_1', teamId: teamId('team_a'), title: 'Bug', color: 'red', status: 'active', ownerId: userId },
      {
        _id: 'tag_2',
        teamId: teamId('team_other_org'),
        title: 'Other',
        color: 'blue',
        status: 'active',
        ownerId: userId,
      },
    ]

    const teamIds = await t.run(async (ctx) => await getUserTeamIds(ctx, userId))
    const visibleTags = filter(tags, (tag) => teamIds.includes(tag.teamId) && tag.status !== 'deleted')

    expect(map(visibleTags, '_id')).toEqual(['tag_1', 'tag_2'])
  })
})
