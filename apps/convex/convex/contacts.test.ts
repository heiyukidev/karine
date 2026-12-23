import { ConvexError } from 'convex/values'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { assign, filter, find, get } from 'lodash'
import type { Doc, Id } from './_generated/dataModel'
import { inboundPendingRowForContact, invitePreviewForContact } from './contacts'
import {
  acceptInviteForUser,
  cancelInviteForUser,
  inviteContactForUser,
  refuseInviteForUser,
  removeContactForUser,
  resendInviteForUser,
} from './lib/contactWrite'
import { CONTACT_REFUSE_COOLDOWN_MS, hashInviteToken } from './lib/contactTokens'
import { CONTACT_INVITE_RATE_LIMIT_PER_HOUR } from './lib/contactInviteRateLimit'
import { attachInviteeUserIdForEmail } from './lib/contactSync'

type TableName = 'contacts' | 'users' | 'taskMemberships' | 'contactInviteRateLimits'

type TableRow = Record<string, unknown> & { _id: string }

const createMockCtx = (tables: {
  contacts?: TableRow[]
  users?: TableRow[]
  taskMemberships?: TableRow[]
  contactInviteRateLimits?: TableRow[]
}) => {
  const contacts = [...(tables.contacts ?? [])]
  const users = [...(tables.users ?? [])]
  const taskMemberships = [...(tables.taskMemberships ?? [])]
  const contactInviteRateLimits = [...(tables.contactInviteRateLimits ?? [])]

  const tableRows = (table: TableName): TableRow[] => {
    if (table === 'contacts') return contacts
    if (table === 'users') return users
    if (table === 'contactInviteRateLimits') return contactInviteRateLimits
    return taskMemberships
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

  const scheduled: unknown[] = []

  return {
    db: {
      normalizeId: (_table: string, id: string) => id,
      query: (table: TableName) => ({
        withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => ({
          collect: async () => matchIndex(tableRows(table), indexFn),
          unique: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
        }),
        collect: async () => [...tableRows(table)],
      }),
      get: async (id: string) =>
        find(
          tableRows('contacts').concat(
            tableRows('users'),
            tableRows('taskMemberships'),
            tableRows('contactInviteRateLimits'),
          ),
          (row) => row._id === id,
        ) ?? null,
      patch: async (id: string, patch: Record<string, unknown>) => {
        for (const table of ['contacts', 'users', 'taskMemberships', 'contactInviteRateLimits'] as TableName[]) {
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
        for (const table of ['contacts', 'users', 'taskMemberships', 'contactInviteRateLimits'] as TableName[]) {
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
      runAfter: vi.fn(async (_delay: number, _fn: unknown, args: unknown) => {
        scheduled.push(args)
      }),
    },
    _contacts: contacts,
    _users: users,
    _taskMemberships: taskMemberships,
    _contactInviteRateLimits: contactInviteRateLimits,
    _scheduled: scheduled,
  }
}

const inviter = {
  _id: 'user_inviter' as Id<'users'>,
  clerkId: 'clerk_inviter',
  firstName: 'Inviter',
  lastName: 'One',
  email: 'inviter@example.com',
  emailNormalized: 'inviter@example.com',
  isActive: true,
  isBlocked: false,
  isEmailValid: true,
  isAgreeingToTermsOfService: true,
} as Doc<'users'>

const invitee = {
  _id: 'user_invitee' as Id<'users'>,
  clerkId: 'clerk_invitee',
  firstName: 'Invitee',
  lastName: 'Two',
  email: 'invitee@example.com',
  emailNormalized: 'invitee@example.com',
  isActive: true,
  isBlocked: false,
  isEmailValid: true,
  isAgreeingToTermsOfService: true,
} as Doc<'users'>

describe('inviteContactForUser', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-09T12:00:00.000Z'))
  })

  it('rejects self-invite', async () => {
    const ctx = createMockCtx({ users: [inviter] })
    await expect(
      inviteContactForUser(ctx as any, { userId: 'user_inviter', email: 'inviter@example.com' }),
    ).rejects.toThrow('Cannot invite yourself')
  })

  it('creates pending contact and schedules email + analytics', async () => {
    const ctx = createMockCtx({ users: [inviter, invitee] })
    const result = await inviteContactForUser(ctx as any, { userId: 'user_inviter', email: 'Invitee@Example.com' })

    expect(result.resent).toBe(false)
    expect(ctx._contacts).toHaveLength(1)
    expect(ctx._contacts[0]).toMatchObject({
      inviterUserId: 'user_inviter',
      inviteeEmailNormalized: 'invitee@example.com',
      inviteeUserId: 'user_invitee',
      status: 'pending',
    })
    expect(ctx.scheduler.runAfter).toHaveBeenCalled()
    expect(ctx._scheduled.length).toBeGreaterThanOrEqual(2)
  })

  it('is idempotent for already-accepted contact', async () => {
    const ctx = createMockCtx({
      users: [inviter, invitee],
      contacts: [
        {
          _id: 'contact_1',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'invitee@example.com',
          inviteeEmailNormalized: 'invitee@example.com',
          inviteeUserId: 'user_invitee',
          status: 'accepted',
          inviteTokenHash: 'hash',
          createdAt: 1,
        },
      ],
    })

    const result = await inviteContactForUser(ctx as any, { userId: 'user_inviter', email: 'invitee@example.com' })
    expect(result).toEqual({ contactId: 'contact_1', resent: false })
    expect(ctx._contacts).toHaveLength(1)
  })

  it('resends pending invite for duplicate email without creating a second row', async () => {
    const ctx = createMockCtx({
      users: [inviter],
      contacts: [
        {
          _id: 'contact_pending',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'new@example.com',
          inviteeEmailNormalized: 'new@example.com',
          status: 'pending',
          inviteTokenHash: 'old_hash',
          createdAt: 1,
        },
      ],
    })

    const result = await inviteContactForUser(ctx as any, { userId: 'user_inviter', email: 'new@example.com' })
    expect(result).toEqual({ contactId: 'contact_pending', resent: true })
    expect(ctx._contacts).toHaveLength(1)
    expect(ctx._contacts[0]?.inviteTokenHash).not.toBe('old_hash')
  })

  it('enforces per-inviter invite rate limit', async () => {
    const ctx = createMockCtx({ users: [inviter] })

    for (let i = 0; i < CONTACT_INVITE_RATE_LIMIT_PER_HOUR; i++) {
      await inviteContactForUser(ctx as any, { userId: 'user_inviter', email: `person${i}@example.com` })
    }

    const error = await inviteContactForUser(ctx as any, {
      userId: 'user_inviter',
      email: 'one-more@example.com',
    }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ConvexError)
    expect((error as ConvexError<string>).data).toBe('Contact invite rate limit exceeded. Try again later.')
  })

  it('names a re-invite day that is past the cooldown in every timezone', async () => {
    // Cooldown ends 23:30 UTC on 20 Dec 2026, which is already 21 Dec in Paris and 21 Dec 13:30 at UTC+14.
    const cooldownEndsAt = Date.UTC(2026, 11, 20, 23, 30)
    const ctx = createMockCtx({
      users: [inviter],
      contacts: [
        {
          _id: 'contact_refused',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'invitee@example.com',
          inviteeEmailNormalized: 'invitee@example.com',
          status: 'refused',
          inviteTokenHash: 'hash',
          createdAt: 1,
          refusedAt: cooldownEndsAt - CONTACT_REFUSE_COOLDOWN_MS,
          cooldownEndsAt,
        },
      ],
    })

    const error = await inviteContactForUser(ctx as any, {
      userId: 'user_inviter',
      email: 'invitee@example.com',
    }).catch((caught: unknown) => caught)
    expect((error as ConvexError<string>).data).toBe('You can invite them again from 22 Dec 2026.')
  })

  it('blocks re-invite during refuse cooldown', async () => {
    const now = Date.now()
    const ctx = createMockCtx({
      users: [inviter],
      contacts: [
        {
          _id: 'contact_refused',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'invitee@example.com',
          inviteeEmailNormalized: 'invitee@example.com',
          status: 'refused',
          inviteTokenHash: 'hash',
          createdAt: 1,
          refusedAt: now,
          cooldownEndsAt: now + CONTACT_REFUSE_COOLDOWN_MS,
        },
      ],
    })

    const error = await inviteContactForUser(ctx as any, {
      userId: 'user_inviter',
      email: 'invitee@example.com',
    }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ConvexError)
    expect((error as ConvexError<string>).data).toMatch(
      /^You can invite them again from \d{1,2} [A-Z][a-z]{2} \d{4}\.$/,
    )
  })
})

describe('acceptInviteForUser', () => {
  it('accepts pending invite for matching email', async () => {
    const ctx = createMockCtx({
      users: [invitee],
      contacts: [
        {
          _id: 'contact_pending',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'invitee@example.com',
          inviteeEmailNormalized: 'invitee@example.com',
          status: 'pending',
          inviteTokenHash: 'hash',
          createdAt: 1,
        },
      ],
    })

    const contactId = await acceptInviteForUser(ctx as any, {
      userId: 'user_invitee',
      contactId: 'contact_pending' as Id<'contacts'>,
    })
    expect(contactId).toBe('contact_pending')
    expect(ctx._contacts[0]?.status).toBe('accepted')
    expect(ctx._contacts[0]?.inviteeUserId).toBe('user_invitee')
  })

  it('hard-fails when signed-in email does not match invite', async () => {
    const wrongUser = { ...invitee, _id: 'user_other' as Id<'users'>, email: 'other@example.com' }
    const ctx = createMockCtx({
      users: [wrongUser],
      contacts: [
        {
          _id: 'contact_pending',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'invitee@example.com',
          inviteeEmailNormalized: 'invitee@example.com',
          status: 'pending',
          inviteTokenHash: 'hash',
          createdAt: 1,
        },
      ],
    })

    await expect(
      acceptInviteForUser(ctx as any, { userId: 'user_other', contactId: 'contact_pending' as Id<'contacts'> }),
    ).rejects.toThrow('Sign in with the email this invite was sent to.')
  })

  it('keeps a missing contact id and token as a programmer error', async () => {
    const ctx = createMockCtx({ users: [invitee] })
    const error = await acceptInviteForUser(ctx as any, { userId: 'user_invitee' }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(ConvexError)
    expect((error as Error).message).toBe('contactId or token is required')
  })
})

describe('invitePreviewForContact', () => {
  const inviterUser = {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@example.com',
  } as Doc<'users'>
  const contact = {
    _id: 'contact_1' as Id<'contacts'>,
    inviteeEmailNormalized: 'b@example.com',
    status: 'refused',
  } as Doc<'contacts'>

  it('keeps a refused invite so the link can confirm the decline', () => {
    expect(invitePreviewForContact(contact, inviterUser)).toMatchObject({
      status: 'refused',
      contactId: 'contact_1',
      inviterDisplayName: 'Ada Lovelace',
      inviteeEmailNormalized: 'b@example.com',
    })
  })

  it('returns a pending invite and hides accepted or missing ones', () => {
    expect(invitePreviewForContact(assign({}, contact, { status: 'pending' }), inviterUser)?.status).toBe('pending')
    expect(invitePreviewForContact(assign({}, contact, { status: 'accepted' }), inviterUser)).toBeNull()
    expect(invitePreviewForContact(null, inviterUser)).toBeNull()
    expect(invitePreviewForContact(contact, null)).toBeNull()
  })
})

describe('refuseInviteForUser', () => {
  it('sets refused status and cooldown', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-09T12:00:00.000Z'))
    const now = Date.now()

    const ctx = createMockCtx({
      users: [invitee],
      contacts: [
        {
          _id: 'contact_pending',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'invitee@example.com',
          inviteeEmailNormalized: 'invitee@example.com',
          status: 'pending',
          inviteTokenHash: 'hash',
          createdAt: 1,
        },
      ],
    })

    await refuseInviteForUser(ctx as any, { userId: 'user_invitee', contactId: 'contact_pending' as Id<'contacts'> })
    expect(ctx._contacts[0]).toMatchObject({
      status: 'refused',
      refusedAt: now,
      cooldownEndsAt: now + CONTACT_REFUSE_COOLDOWN_MS,
    })
  })
})

describe('cancelInviteForUser', () => {
  it('deletes pending invite without cooldown residue', async () => {
    const ctx = createMockCtx({
      contacts: [
        {
          _id: 'contact_pending',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'invitee@example.com',
          inviteeEmailNormalized: 'invitee@example.com',
          status: 'pending',
          inviteTokenHash: 'hash',
          createdAt: 1,
        },
      ],
    })

    await cancelInviteForUser(ctx as any, { userId: 'user_inviter', contactId: 'contact_pending' as Id<'contacts'> })
    expect(ctx._contacts).toHaveLength(0)
  })
})

describe('removeContactForUser', () => {
  it('deletes contact and memberships granted by owner', async () => {
    const ctx = createMockCtx({
      contacts: [
        {
          _id: 'contact_accepted',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'invitee@example.com',
          inviteeEmailNormalized: 'invitee@example.com',
          inviteeUserId: 'user_invitee',
          status: 'accepted',
          inviteTokenHash: 'hash',
          createdAt: 1,
        },
      ],
      taskMemberships: [
        {
          _id: 'membership_1',
          taskId: 'task_1',
          userId: 'user_invitee',
          teamId: null,
          grantedByUserId: 'user_inviter',
          grantedAt: 1,
        },
        {
          _id: 'membership_2',
          taskId: 'task_2',
          userId: 'user_invitee',
          teamId: null,
          grantedByUserId: 'user_other',
          grantedAt: 1,
        },
      ],
    })

    await removeContactForUser(ctx as any, { userId: 'user_inviter', contactId: 'contact_accepted' as Id<'contacts'> })
    expect(ctx._contacts).toHaveLength(0)
    expect(ctx._taskMemberships).toHaveLength(1)
    expect(ctx._taskMemberships[0]?._id).toBe('membership_2')
  })
})

describe('resendInviteForUser', () => {
  it('remints token for pending invite', async () => {
    const ctx = createMockCtx({
      users: [inviter],
      contacts: [
        {
          _id: 'contact_pending',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'invitee@example.com',
          inviteeEmailNormalized: 'invitee@example.com',
          status: 'pending',
          inviteTokenHash: 'old_hash',
          createdAt: 1,
        },
      ],
    })

    await resendInviteForUser(ctx as any, { userId: 'user_inviter', contactId: 'contact_pending' as Id<'contacts'> })
    expect(ctx._contacts[0]?.inviteTokenHash).not.toBe('old_hash')
  })
})

describe('attachInviteeUserIdForEmail', () => {
  it('attaches user id to pending contacts without auto-accept', async () => {
    const ctx = createMockCtx({
      contacts: [
        {
          _id: 'contact_pending',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'invitee@example.com',
          inviteeEmailNormalized: 'invitee@example.com',
          status: 'pending',
          inviteTokenHash: 'hash',
          createdAt: 1,
        },
      ],
    })

    await attachInviteeUserIdForEmail(ctx as any, 'user_invitee' as Id<'users'>, 'invitee@example.com')
    expect(ctx._contacts[0]?.inviteeUserId).toBe('user_invitee')
    expect(ctx._contacts[0]?.status).toBe('pending')
  })
})

describe('acceptInviteForUser token path', () => {
  it('accepts via opaque token', async () => {
    const token = 'test-token-value'
    const tokenHash = await hashInviteToken(token)
    const ctx = createMockCtx({
      users: [invitee],
      contacts: [
        {
          _id: 'contact_pending',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'invitee@example.com',
          inviteeEmailNormalized: 'invitee@example.com',
          status: 'pending',
          inviteTokenHash: tokenHash,
          createdAt: 1,
        },
      ],
    })

    const contactId = await acceptInviteForUser(ctx as any, { userId: 'user_invitee', token })
    expect(contactId).toBe('contact_pending')
    expect(ctx._contacts[0]?.status).toBe('accepted')
  })
})

describe('inboundPendingRowForContact', () => {
  it('returns inviter display name using first+last or email fallback', async () => {
    const ctx = createMockCtx({
      users: [
        {
          _id: 'user_inviter',
          firstName: 'Ada',
          lastName: 'Lovelace',
          email: 'ada@example.com',
          emailNormalized: 'ada@example.com',
        },
      ],
      contacts: [
        {
          _id: 'contact_pending',
          inviterUserId: 'user_inviter',
          inviteeEmail: 'invitee@example.com',
          inviteeEmailNormalized: 'invitee@example.com',
          status: 'pending',
          inviteTokenHash: 'hash',
          createdAt: 1,
        },
      ],
    })

    const row = await inboundPendingRowForContact(ctx as any, ctx._contacts[0] as any)
    expect(row.inviterDisplayName).toBe('Ada Lovelace')
  })
})
