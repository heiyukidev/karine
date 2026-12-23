// @vitest-environment edge-runtime
import { describe, expect, it } from 'vitest'
import { compact, filter, get, map } from 'lodash'
import { loadUserIdsForTeam } from './teamMemberLinks'
import { resolveReminderNotifyRecipients } from './reminderNotify'
import { teamAccessBackend } from './teamAccess.fixture.test'

describe('loadUserIdsForTeam', () => {
  it('includes link-only members when memberIds is empty (migration done)', async () => {
    const { t, teamId } = await teamAccessBackend({
      teams: { team_a: {} },
      links: [
        { userId: 'member_1', team: 'team_a' },
        { userId: 'member_2', team: 'team_a' },
        { userId: 'other', team: 'team_b' },
      ],
    })

    await expect(t.run(async (ctx) => await loadUserIdsForTeam(ctx, teamId('team_a')))).resolves.toEqual([
      'member_1',
      'member_2',
    ])
  })

  it('unions links with legacy memberIds and ownerIds when migration is not done', async () => {
    const { t, teamId } = await teamAccessBackend({
      teams: { team_a: { memberIds: ['legacy_member'], ownerIds: ['legacy_owner'] } },
      links: [{ userId: 'link_member', team: 'team_a' }],
      migrationDone: false,
    })

    const userIds = await t.run(async (ctx) => await loadUserIdsForTeam(ctx, teamId('team_a')))
    expect(userIds.sort()).toEqual(['legacy_member', 'legacy_owner', 'link_member'])
  })

  it('does not use memberIds-only as the sole path when migration is done', async () => {
    const { t, teamId } = await teamAccessBackend({
      teams: { team_a: { memberIds: ['legacy_only'] } },
      links: [{ userId: 'link_member', team: 'team_a' }],
    })

    await expect(t.run(async (ctx) => await loadUserIdsForTeam(ctx, teamId('team_a')))).resolves.toEqual([
      'link_member',
    ])
  })
})

describe('resolveReminderNotifyRecipients', () => {
  it('unions link members with task owner, unique, Archive only for owner', async () => {
    const ownerId = 'owner_1'
    const { t, teamId } = await teamAccessBackend({
      teams: { team_a: {} },
      links: [
        { userId: 'member_1', team: 'team_a' },
        { userId: ownerId, team: 'team_a' },
        { userId: 'member_1', team: 'team_a' },
      ],
    })

    const recipients = await t.run(
      async (ctx) => await resolveReminderNotifyRecipients(ctx, { teamId: teamId('team_a'), ownerId }),
    )
    const userIds = map(recipients, 'userId').sort()
    expect(userIds).toEqual(['member_1', ownerId])
    expect(compact(map(filter(recipients, 'includeArchive'), 'userId'))).toEqual([ownerId])
    expect(get(filter(recipients, { userId: 'member_1' }), [0, 'includeArchive'])).toBe(false)
  })

  it('includes owner even when they are not a link member', async () => {
    const { t, teamId } = await teamAccessBackend({
      teams: { team_a: {} },
      links: [{ userId: 'member_1', team: 'team_a' }],
    })

    const recipients = await t.run(
      async (ctx) => await resolveReminderNotifyRecipients(ctx, { teamId: teamId('team_a'), ownerId: 'owner_1' }),
    )
    expect(map(recipients, 'userId').sort()).toEqual(['member_1', 'owner_1'])
    expect(get(filter(recipients, { userId: 'owner_1' }), [0, 'includeArchive'])).toBe(true)
  })
})
