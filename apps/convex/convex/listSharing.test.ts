import { ConvexError } from 'convex/values'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { filter, find, get } from 'lodash'
import type { Doc, Id } from './_generated/dataModel'
import * as productAnalytics from './lib/productAnalytics'
import {
  revokeListShareGrantsForInviteeFromInviter,
  shareListToContactHandler,
  unshareListFromContactHandler,
} from './lib/listSharing'

type TableName = 'contacts' | 'users' | 'teams' | 'orgs' | 'listShareGrants' | 'listShareHistory' | 'teamMemberLinks'

type TableRow = Record<string, unknown> & { _id: string }

const createMockCtx = (tables: {
  contacts?: TableRow[]
  users?: TableRow[]
  teams?: TableRow[]
  orgs?: TableRow[]
  listShareGrants?: TableRow[]
  listShareHistory?: TableRow[]
  teamMemberLinks?: TableRow[]
}) => {
  const contacts = [...(tables.contacts ?? [])]
  const users = [...(tables.users ?? [])]
  const teams = [...(tables.teams ?? [])]
  const orgs = [...(tables.orgs ?? [])]
  const listShareGrants = [...(tables.listShareGrants ?? [])]
  const listShareHistory = [...(tables.listShareHistory ?? [])]
  const teamMemberLinks = [...(tables.teamMemberLinks ?? [])]

  const tableRows = (table: TableName): TableRow[] => {
    if (table === 'contacts') return contacts
    if (table === 'users') return users
    if (table === 'teams') return teams
    if (table === 'orgs') return orgs
    if (table === 'listShareGrants') return listShareGrants
    if (table === 'listShareHistory') return listShareHistory
    return teamMemberLinks
  }

  const matchIndex = (
    rows: TableRow[],
    indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown,
  ) => {
    const constraints: [string, unknown][] = []
    const q = {
      eq: (field: string, value: unknown) => {
        constraints.push([field, value])
        return q
      },
    }
    indexFn(q)
    return filter(rows, (row) => constraints.every(([field, value]) => get(row, field) === value))
  }

  return {
    db: {
      normalizeId: (_table: string, id: string) => id,
      query: (table: TableName) => ({
        withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => ({
          collect: async () => matchIndex(tableRows(table), indexFn),
          unique: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
          first: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
        }),
      }),
      get: async (id: string) => {
        for (const table of ['teams', 'contacts', 'users', 'orgs'] as const) {
          const row = find(tableRows(table), (item) => item._id === id)
          if (row) return row
        }
        return null
      },
      patch: async (id: string, patch: Record<string, unknown>) => {
        for (const table of ['teams', 'contacts', 'users', 'orgs'] as TableName[]) {
          const rows = tableRows(table)
          const idx = rows.findIndex((row) => row._id === id)
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...patch }
            return
          }
        }
      },
      insert: async (table: TableName, doc: Record<string, unknown>) => {
        const id = `${table}_${Math.random().toString(36).slice(2, 10)}`
        tableRows(table).push({ ...doc, _id: id })
        return id
      },
      delete: async (id: string) => {
        for (const table of [
          'listShareGrants',
          'listShareHistory',
          'teamMemberLinks',
          'contacts',
          'teams',
        ] as TableName[]) {
          const rows = tableRows(table)
          const idx = rows.findIndex((row) => row._id === id)
          if (idx >= 0) {
            rows.splice(idx, 1)
            return
          }
        }
      },
    },
    scheduler: {
      runAfter: vi.fn(),
    },
    _teams: teams,
    _listShareGrants: listShareGrants,
    _listShareHistory: listShareHistory,
    _teamMemberLinks: teamMemberLinks,
  }
}

const ownerUser = {
  _id: 'owner_1',
  clerkId: 'clerk_owner',
  firstName: 'Owner',
  lastName: 'User',
  email: 'owner@example.com',
  isActive: true,
  isBlocked: false,
  isEmailValid: true,
  isAgreeingToTermsOfService: true,
} as Doc<'users'>

const baseTeam = {
  _id: 'team_1',
  name: 'Shared List',
  orgId: 'org_1',
  memberIds: [],
  ownerIds: ['owner_1'],
  isActive: true,
  isDeletable: true,
}

const baseOrg = {
  _id: 'org_1',
  name: 'Org',
  ownerIds: ['owner_1'],
  isActive: true,
}

const acceptedContact = {
  _id: 'contact_1',
  inviterUserId: 'owner_1',
  inviteeEmail: 'friend@example.com',
  inviteeEmailNormalized: 'friend@example.com',
  inviteeUserId: 'friend_1',
  status: 'accepted',
  createdAt: 1,
}

const baseFixture = () =>
  createMockCtx({
    users: [ownerUser],
    teams: [{ ...baseTeam }],
    orgs: [{ ...baseOrg }],
    contacts: [{ ...acceptedContact }],
    teamMemberLinks: [{ _id: 'link_1', userId: 'owner_1', teamId: 'team_1' }],
  })

describe('listSharing', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
  })

  it('share adds org member grant and team membership', async () => {
    const ctx = baseFixture()
    ctx._teams.push({
      _id: 'team_inbox',
      name: 'Inbox',
      orgId: 'org_1',
      memberIds: ['friend_1'],
      ownerIds: ['owner_1'],
      isActive: true,
      isDeletable: false,
    })

    const result = await shareListToContactHandler(
      ctx as any,
      { teamId: 'team_1', contactId: 'contact_1' as Id<'contacts'> },
      ownerUser,
    )

    expect(result.shared).toBe(true)
    expect(ctx._teams[0]?.memberIds).toEqual(['friend_1'])
    expect(ctx._listShareGrants).toHaveLength(1)
    expect(ctx._listShareHistory).toHaveLength(1)
    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ event: 'list_shared' }),
    )
  })

  it('share rejects contact not in org', async () => {
    const ctx = baseFixture()

    const error = await shareListToContactHandler(
      ctx as any,
      { teamId: 'team_1', contactId: 'contact_1' as Id<'contacts'> },
      ownerUser,
    ).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ConvexError)
    expect((error as ConvexError<string>).data).toBe('Contact must be a member of this organization')
  })

  it('share to existing member is a no-op', async () => {
    const ctx = baseFixture()
    ctx._teams[0] = { ...baseTeam, memberIds: ['friend_1'] }

    const result = await shareListToContactHandler(
      ctx as any,
      { teamId: 'team_1', contactId: 'contact_1' as Id<'contacts'> },
      ownerUser,
    )

    expect(result.shared).toBe(false)
    expect(ctx._listShareGrants).toHaveLength(0)
  })

  it('unshare removes grant-added membership but not owners', async () => {
    const ctx = baseFixture()
    ctx._teams[0] = { ...baseTeam, memberIds: ['friend_1'] }
    ctx._listShareGrants.push({
      _id: 'grant_1',
      teamId: 'team_1',
      userId: 'friend_1',
      grantedByUserId: 'owner_1',
      grantedAt: 1,
    })

    const result = await unshareListFromContactHandler(
      ctx as any,
      { teamId: 'team_1', contactId: 'contact_1' as Id<'contacts'> },
      ownerUser,
    )

    expect(result.removedMembership).toBe(true)
    expect(ctx._teams[0]?.memberIds).toEqual([])
    expect(ctx._listShareGrants).toHaveLength(0)
  })

  it('removeContact revokes list share grants from inviter', async () => {
    const ctx = baseFixture()
    ctx._teams[0] = { ...baseTeam, memberIds: ['friend_1'] }
    ctx._listShareGrants.push({
      _id: 'grant_1',
      teamId: 'team_1',
      userId: 'friend_1',
      grantedByUserId: 'owner_1',
      grantedAt: 1,
    })

    const revoked = await revokeListShareGrantsForInviteeFromInviter(ctx as any, 'owner_1', 'friend_1')

    expect(revoked).toBe(1)
    expect(ctx._listShareGrants).toHaveLength(0)
    expect(ctx._teams[0]?.memberIds).toEqual([])
  })
})
