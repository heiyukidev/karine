import { describe, expect, it } from 'vitest'
import { TEAM_MEMBER_LINKS_MIGRATION_KEY } from './lib/teamMemberLinks'
import { createMultiTableMockCtx } from './tasks.interactions.fixture.test'
import { createForCurrentUser } from './dashboards'

type CreateDashboardArgs = { name: string; orgId: string; teamIds: string[] }

const createDashboardForCurrentUser = (
  createForCurrentUser as unknown as {
    _handler: (
      ctx: unknown,
      args: CreateDashboardArgs,
    ) => Promise<{ name: string; orgId: string; teamIds: string[]; userId: string; isActive: boolean }>
  }
)._handler

const linkOnlyMembershipFixture = () => {
  const userId = 'user_1'
  const orgId = 'org_1'
  const ctx = createMultiTableMockCtx({
    users: [{ _id: userId, clerkId: 'clerk_user_1' }],
    orgs: [{ _id: orgId, name: 'Org 1', ownerIds: [], isActive: true }],
    teams: [
      {
        _id: 'team_a',
        orgId,
        name: 'Team A',
        memberIds: [],
        ownerIds: [],
        isActive: true,
        isDeletable: true,
      },
      {
        _id: 'team_other_org',
        orgId: 'org_2',
        name: 'Other org team',
        memberIds: [],
        ownerIds: [],
        isActive: true,
        isDeletable: true,
      },
    ],
    teamMemberLinks: [
      { _id: 'link_1', userId, teamId: 'team_a' },
      { _id: 'link_2', userId, teamId: 'team_other_org' },
    ],
    migrationFlags: [{ _id: 'flag_1', key: TEAM_MEMBER_LINKS_MIGRATION_KEY, done: true }],
    dashboards: [],
  })
  return { userId, orgId, ctx }
}

describe('dashboard write membership seam', () => {
  it('createForCurrentUser allows link-only List membership', async () => {
    const { userId, orgId, ctx } = linkOnlyMembershipFixture()

    await expect(
      createDashboardForCurrentUser(ctx, { name: 'Ops', orgId, teamIds: ['team_a'] }),
    ).resolves.toMatchObject({
      name: 'Ops',
      orgId,
      userId,
      teamIds: ['team_a'],
      isActive: true,
    })
  })
})
