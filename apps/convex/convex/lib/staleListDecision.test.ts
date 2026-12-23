import { beforeEach, describe, expect, it, vi } from 'vitest'

const teamWrite = vi.hoisted(() => ({
  archiveTeamForUser: vi.fn(async () => null),
  renameTeamForUser: vi.fn(async () => null),
}))
vi.mock('./teamWrite', () => teamWrite)

import { applyStaleListDecision } from './staleListDecision'

const OWNER = 'user_owner'
const MEMBER = 'user_member'
const ORG = 'org_1'

const list = {
  _id: 'team_garden',
  orgId: ORG,
  name: 'Garden',
  memberIds: [OWNER, MEMBER],
  ownerIds: [OWNER],
  isActive: true,
  isDeletable: true,
}

const ctx = {
  db: {
    normalizeId: (_table: string, id: string) => (id.startsWith('team_') ? id : null),
    get: async (id: string) => (id === list._id ? list : null),
  },
} as never

const user = (id: string) => ({ _id: id }) as never

const decide = (userId: string, decision: 'open' | 'archive' | 'markCollection' | 'keep', listId = list._id) =>
  applyStaleListDecision(ctx, user(userId), { orgId: ORG, listId, decision })

describe('applyStaleListDecision', () => {
  beforeEach(() => {
    teamWrite.archiveTeamForUser.mockClear()
    teamWrite.renameTeamForUser.mockClear()
  })

  it('archives the List through the List archive write for its owner', async () => {
    await expect(decide(OWNER, 'archive')).resolves.toEqual({ ok: true, decision: 'archive', listId: list._id })
    expect(teamWrite.archiveTeamForUser).toHaveBeenCalledWith(ctx, { userId: OWNER, teamId: list._id })
  })

  it('marks the List as a Collection through the List kind write for its owner', async () => {
    await decide(OWNER, 'markCollection')
    expect(teamWrite.renameTeamForUser).toHaveBeenCalledWith(ctx, {
      userId: OWNER,
      teamId: list._id,
      kind: 'collection',
    })
  })

  it.each([
    ['archive', 'Only the List owner can archive this List'],
    ['markCollection', 'Only the List owner can mark this List as a Collection'],
  ] as const)('refuses %s for a member who does not own the List', async (decision, message) => {
    await expect(decide(MEMBER, decision)).rejects.toThrow(message)
    expect(teamWrite.archiveTeamForUser).not.toHaveBeenCalled()
    expect(teamWrite.renameTeamForUser).not.toHaveBeenCalled()
  })

  it.each(['open', 'keep'] as const)('lets any member %s without a write', async (decision) => {
    await expect(decide(MEMBER, decision)).resolves.toEqual({ ok: true, decision, listId: list._id })
    expect(teamWrite.archiveTeamForUser).not.toHaveBeenCalled()
    expect(teamWrite.renameTeamForUser).not.toHaveBeenCalled()
  })

  it('refuses a List outside the org, a missing List, and a user who is not a member', async () => {
    await expect(
      applyStaleListDecision(ctx, user(OWNER), { orgId: 'org_2', listId: list._id, decision: 'keep' }),
    ).rejects.toThrow('List not found')
    await expect(decide(OWNER, 'keep', 'not-an-id')).rejects.toThrow('List not found')
    await expect(decide('user_stranger', 'open')).rejects.toThrow('Access denied')
  })
})
