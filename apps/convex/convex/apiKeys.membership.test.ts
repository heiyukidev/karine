import { describe, expect, it } from 'vitest'
import { TEAM_MEMBER_LINKS_MIGRATION_KEY } from './lib/teamMemberLinks'
import { createMultiTableMockCtx } from './tasks.interactions.fixture.test'
import { createForCurrentUser } from './apiKeys'

type CreateApiKeyArgs = { name: string; keyHash: string; keyPrefix: string; teamIds: string[] }

const createApiKeyForCurrentUser = (
  createForCurrentUser as unknown as {
    _handler: (
      ctx: unknown,
      args: CreateApiKeyArgs,
    ) => Promise<{ name: string; keyPrefix: string; teamIds: string[]; isActive: boolean }>
  }
)._handler

const linkOnlyMembershipFixture = () => {
  const userId = 'user_1'
  const ctx = createMultiTableMockCtx({
    users: [{ _id: userId, clerkId: 'clerk_user_1' }],
    teams: [
      {
        _id: 'team_a',
        orgId: 'org_1',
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
    apiKeys: [],
  })
  return { userId, ctx }
}

describe('API keys write membership seam', () => {
  it('createForCurrentUser allows link-only List membership', async () => {
    const { ctx } = linkOnlyMembershipFixture()

    await expect(
      createApiKeyForCurrentUser(ctx, {
        name: 'CI',
        keyHash: 'hash_1',
        keyPrefix: 'kar_xx',
        teamIds: ['team_a'],
      }),
    ).resolves.toMatchObject({
      name: 'CI',
      keyPrefix: 'kar_xx',
      teamIds: ['team_a'],
      isActive: true,
    })
  })
})
