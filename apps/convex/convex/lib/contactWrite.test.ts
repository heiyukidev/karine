import { concat, filter, find, forEach, get } from 'lodash'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Id } from '../_generated/dataModel'
import { CONTACT_REFUSE_COOLDOWN_MS } from './contactTokens'
import * as listSharing from './listSharing'
import * as productAnalytics from './productAnalytics'
import { inviteContactForUser, refuseInviteForUser, removeContactForUser } from './contactWrite'

const INVITER_ID = 'user_inviter'
const INVITEE_ID = 'user_invitee'

type TableRow = Record<string, unknown> & { _id: string }

const inviterUser: TableRow = {
  _id: INVITER_ID,
  firstName: 'Inviter',
  lastName: 'One',
  email: 'inviter@example.com',
  emailNormalized: 'inviter@example.com',
}

const inviteeUser: TableRow = {
  _id: INVITEE_ID,
  firstName: 'Invitee',
  lastName: 'Two',
  email: 'invitee@example.com',
  emailNormalized: 'invitee@example.com',
}

function createCtx(options?: { contacts?: TableRow[]; users?: TableRow[]; taskMemberships?: TableRow[] }) {
  const tables: Record<string, TableRow[]> = {
    contacts: [...(options?.contacts ?? [])],
    users: [...(options?.users ?? [])],
    taskMemberships: [...(options?.taskMemberships ?? [])],
    contactInviteRateLimits: [],
  }

  const allRows = () =>
    concat(tables.contacts!, tables.users!, tables.taskMemberships!, tables.contactInviteRateLimits!)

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

  const ctx = {
    db: {
      normalizeId: (_table: string, id: string) => id,
      query: (table: string) => ({
        withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => ({
          collect: async () => matchIndex(tables[table] ?? [], indexFn),
          unique: async () => matchIndex(tables[table] ?? [], indexFn)[0] ?? null,
        }),
      }),
      get: vi.fn(async (id: string) => find(allRows(), (row) => row._id === id) ?? null),
      insert: vi.fn(async (table: string, doc: Record<string, unknown>) => {
        const id = `${table}_${(tables[table] ?? []).length + 1}`
        tables[table]!.push({ ...doc, _id: id })
        return id
      }),
      patch: vi.fn(async (id: string, patch: Record<string, unknown>) => {
        forEach(tables, (rows) => {
          const row = find(rows, (r) => r._id === id)
          if (row) Object.assign(row, patch)
        })
      }),
      delete: vi.fn(async (id: string) => {
        forEach(tables, (rows) => {
          const idx = rows.findIndex((r) => r._id === id)
          if (idx >= 0) rows.splice(idx, 1)
        })
      }),
    },
    scheduler: { runAfter: vi.fn(async () => undefined) },
  }

  return { ctx, tables }
}

const pendingContact = (overrides?: Partial<TableRow>): TableRow => ({
  _id: 'contact_1',
  inviterUserId: INVITER_ID,
  inviteeEmail: 'invitee@example.com',
  inviteeEmailNormalized: 'invitee@example.com',
  status: 'pending',
  inviteTokenHash: 'hash',
  createdAt: 1,
  ...overrides,
})

describe('inviteContactForUser', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-09T12:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('throws User not found when the actor id does not resolve', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const { ctx } = createCtx()

    await expect(
      inviteContactForUser(ctx as never, { userId: 'user_missing', email: 'someone@example.com' }),
    ).rejects.toThrow('User not found')
    expect(productAnalytics.scheduleDomainEvent).not.toHaveBeenCalled()
  })

  it('re-invites after the refuse cooldown has expired and emits contact_invite_sent', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const now = Date.now()
    const refused = pendingContact({
      status: 'refused',
      refusedAt: now - CONTACT_REFUSE_COOLDOWN_MS - 1000,
      cooldownEndsAt: now - 1000,
      inviteeUserId: INVITEE_ID,
    })
    const { ctx, tables } = createCtx({ users: [inviterUser, inviteeUser], contacts: [refused] })

    const result = await inviteContactForUser(ctx as never, {
      userId: INVITER_ID,
      email: 'invitee@example.com',
    })

    expect(result).toEqual({ contactId: 'contact_1', resent: false })
    expect(tables.contacts![0]).toMatchObject({
      status: 'pending',
      refusedAt: undefined,
      cooldownEndsAt: undefined,
    })
    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: INVITER_ID,
      event: 'contact_invite_sent',
      properties: { contact_id: 'contact_1' },
    })
  })
})

describe('refuseInviteForUser', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('notifies the inviter and emits contact_invite_refused with opaque ids only', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const { ctx } = createCtx({ users: [inviteeUser], contacts: [pendingContact()] })

    await refuseInviteForUser(ctx as never, { userId: INVITEE_ID, contactId: 'contact_1' as Id<'contacts'> })

    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: INVITEE_ID,
      event: 'contact_invite_refused',
      properties: { contact_id: 'contact_1' },
    })
    expect(ctx.scheduler.runAfter).toHaveBeenCalledWith(
      0,
      expect.anything(),
      expect.objectContaining({ userId: INVITER_ID, title: 'Contact invite declined' }),
    )
  })
})

describe('removeContactForUser', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('revokes list share grants from the inviter and deletes granted task memberships', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const revokeSpy = vi.spyOn(listSharing, 'revokeListShareGrantsForInviteeFromInviter').mockResolvedValue(0)

    const accepted = pendingContact({ status: 'accepted', inviteeUserId: INVITEE_ID })
    const { ctx, tables } = createCtx({
      contacts: [accepted],
      taskMemberships: [
        { _id: 'membership_1', taskId: 'task_1', userId: INVITEE_ID, grantedByUserId: INVITER_ID },
        { _id: 'membership_2', taskId: 'task_2', userId: INVITEE_ID, grantedByUserId: 'user_other' },
      ],
    })

    await removeContactForUser(ctx as never, { userId: INVITER_ID, contactId: 'contact_1' as Id<'contacts'> })

    expect(revokeSpy).toHaveBeenCalledWith(ctx, INVITER_ID, INVITEE_ID)
    expect(tables.contacts).toHaveLength(0)
    expect(tables.taskMemberships).toHaveLength(1)
    expect(get(tables.taskMemberships![0], '_id')).toBe('membership_2')
    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: INVITER_ID,
      event: 'contact_removed',
      properties: { contact_id: 'contact_1' },
    })
  })

  it('rejects removal of a non-accepted contact', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const { ctx } = createCtx({ contacts: [pendingContact()] })

    await expect(
      removeContactForUser(ctx as never, { userId: INVITER_ID, contactId: 'contact_1' as Id<'contacts'> }),
    ).rejects.toThrow('Only accepted contacts can be removed')
  })
})
