import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { filter, find, get } from 'lodash'
import type { Doc, Id } from './_generated/dataModel'
import * as auth from './lib/auth'
import * as productAnalytics from './lib/productAnalytics'
import * as taskAttachments from './lib/taskAttachments'
import {
  buildShareUpdateSummaryBody,
  enqueueShareUpdateNotify,
  flushShareUpdateNotifyHandler,
  resolveShareNotifyDelivery,
  resolveShareUpdateChannel,
  SHARE_UPDATE_DEBOUNCE_MS,
} from './lib/taskShareNotify'
import {
  listShareHistoryForTaskHandler,
  placeMembershipHandler,
  shareToContactHandler,
  toggleMyDoneHandler,
  unshareFromContactHandler,
} from './taskSharing'
import { updateShareUpdateChannelForCurrentUserHandler } from './users'
import { addAttachmentsForUser, removeAttachmentForUser } from './lib/taskAttachmentWrite'
import { updateForUserInner } from './lib/taskWrite'

type TableName =
  | 'contacts'
  | 'users'
  | 'tasks'
  | 'taskMemberships'
  | 'taskShareHistory'
  | 'taskShareNotifyDebounces'
  | 'teams'
  | 'teamMemberLinks'

type TableRow = Record<string, unknown> & { _id: string }

const createMockCtx = (tables: Partial<Record<TableName, TableRow[]>>) => {
  const contacts = [...(tables.contacts ?? [])]
  const users = [...(tables.users ?? [])]
  const tasks = [...(tables.tasks ?? [])]
  const taskMemberships = [...(tables.taskMemberships ?? [])]
  const taskShareHistory = [...(tables.taskShareHistory ?? [])]
  const taskShareNotifyDebounces = [...(tables.taskShareNotifyDebounces ?? [])]
  const teams = [...(tables.teams ?? [])]
  const teamMemberLinks = [...(tables.teamMemberLinks ?? [])]

  const tableRows = (table: TableName): TableRow[] => {
    if (table === 'contacts') return contacts
    if (table === 'users') return users
    if (table === 'tasks') return tasks
    if (table === 'taskMemberships') return taskMemberships
    if (table === 'taskShareHistory') return taskShareHistory
    if (table === 'taskShareNotifyDebounces') return taskShareNotifyDebounces
    if (table === 'teams') return teams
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

  const scheduled: Array<{ delay: number; fn: unknown; payload: unknown }> = []

  return {
    db: {
      normalizeId: (_table: string, id: string) => id,
      query: (table: TableName) => ({
        withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => ({
          collect: async () => matchIndex(tableRows(table), indexFn),
          unique: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
          first: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
        }),
        filter: () => ({
          collect: async () => [...tableRows(table)],
        }),
        collect: async () => [...tableRows(table)],
      }),
      get: async (id: string) => {
        for (const table of [
          'tasks',
          'contacts',
          'users',
          'taskMemberships',
          'taskShareHistory',
          'taskShareNotifyDebounces',
          'teams',
          'teamMemberLinks',
        ] as TableName[]) {
          const row = find(tableRows(table), (item) => item._id === id)
          if (row) return row
        }
        return null
      },
      patch: async (id: string, patch: Record<string, unknown>) => {
        for (const table of [
          'tasks',
          'contacts',
          'users',
          'taskMemberships',
          'taskShareHistory',
          'taskShareNotifyDebounces',
          'teams',
          'teamMemberLinks',
        ] as TableName[]) {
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
          'tasks',
          'contacts',
          'users',
          'taskMemberships',
          'taskShareHistory',
          'taskShareNotifyDebounces',
          'teams',
          'teamMemberLinks',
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
      runAfter: vi.fn(async (delay: number, fn: unknown, payload: unknown) => {
        scheduled.push({ delay, fn, payload })
      }),
    },
    auth: {
      getUserIdentity: async () => ({ subject: 'clerk_owner' }),
    },
    _contacts: contacts,
    _users: users,
    _tasks: tasks,
    _taskMemberships: taskMemberships,
    _taskShareHistory: taskShareHistory,
    _taskShareNotifyDebounces: taskShareNotifyDebounces,
    _teams: teams,
    _scheduled: scheduled,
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

const recipientUser = {
  _id: 'recipient_1',
  clerkId: 'clerk_recipient',
  firstName: 'Recipient',
  lastName: 'User',
  email: 'recipient@example.com',
  isActive: true,
  isBlocked: false,
  isEmailValid: true,
  isAgreeingToTermsOfService: true,
} as Doc<'users'>

const baseFixture = () =>
  createMockCtx({
    users: [ownerUser, recipientUser],
    teams: [
      {
        _id: 'team_origin',
        orgId: 'org_1',
        name: 'Origin List',
        memberIds: ['owner_1'],
        ownerIds: ['owner_1'],
        isActive: true,
        isDeletable: true,
      },
      {
        _id: 'team_place',
        orgId: 'org_1',
        name: 'Place List',
        memberIds: ['recipient_1'],
        ownerIds: ['recipient_1'],
        isActive: true,
        isDeletable: true,
      },
    ],
    teamMemberLinks: [
      { _id: 'link_owner', userId: 'owner_1', teamId: 'team_origin' },
      { _id: 'link_recipient_place', userId: 'recipient_1', teamId: 'team_place' },
    ],
    contacts: [
      {
        _id: 'contact_1',
        inviterUserId: 'owner_1',
        inviteeEmail: 'recipient@example.com',
        inviteeEmailNormalized: 'recipient@example.com',
        inviteeUserId: 'recipient_1',
        status: 'accepted',
        inviteTokenHash: 'hash',
        createdAt: Date.now(),
      },
    ],
    tasks: [
      {
        _id: 'task_1',
        title: 'Shared task',
        status: 'active',
        priority: 'Neutral',
        ownerId: 'owner_1',
        teamId: 'team_origin',
      },
    ],
    taskMemberships: [
      {
        _id: 'membership_1',
        taskId: 'task_1',
        userId: 'recipient_1',
        teamId: null,
        grantedByUserId: 'owner_1',
        grantedAt: Date.now(),
        source: 'direct',
      },
    ],
  })

describe('task share history and notify', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
  })

  it('writes history on share and my-Done', async () => {
    const ctx = baseFixture()
    ctx._taskMemberships.length = 0

    await shareToContactHandler(ctx as any, { taskId: 'task_1', contactId: 'contact_1' as Id<'contacts'> }, ownerUser)

    await toggleMyDoneHandler(ctx as any, { taskId: 'task_1', myDone: true }, recipientUser)

    const eventTypes = ctx._taskShareHistory.map((row) => row.eventType)
    expect(eventTypes).toContain('share')
    expect(eventTypes).toContain('my_done')
  })

  it('owner-only history query returns rows for owner', async () => {
    const ctx = baseFixture()
    ctx._taskShareHistory.push({
      _id: 'history_1',
      taskId: 'task_1',
      actorUserId: 'recipient_1',
      createdAt: Date.now(),
      eventType: 'my_done',
    })

    const queryCtx = {
      ...ctx,
      auth: { getUserIdentity: async () => ({ subject: 'clerk_owner' }) },
    }

    const rows = await listShareHistoryForTaskHandler(queryCtx as any, { taskId: 'task_1' }, ownerUser)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.eventType).toBe('my_done')
  })

  it('history query rejects unknown taskId', async () => {
    const ctx = baseFixture()
    const queryCtx = {
      ...ctx,
      auth: { getUserIdentity: async () => ({ subject: 'clerk_owner' }) },
    }

    await expect(
      listShareHistoryForTaskHandler(queryCtx as any, { taskId: 'task_missing' }, ownerUser),
    ).rejects.toThrow('Access denied')
  })

  it('history query rejects non-owner', async () => {
    const ctx = baseFixture()
    const queryCtx = {
      ...ctx,
      auth: { getUserIdentity: async () => ({ subject: 'clerk_recipient' }) },
    }

    await expect(listShareHistoryForTaskHandler(queryCtx as any, { taskId: 'task_1' }, recipientUser)).rejects.toThrow(
      'Access denied',
    )
  })

  it('updateShareUpdateChannelForCurrentUser defaults push and emits analytics', async () => {
    const ctx = baseFixture()
    expect(resolveShareUpdateChannel(ownerUser)).toBe('push')

    await updateShareUpdateChannelForCurrentUserHandler(ctx as any, { channel: 'email' }, ownerUser)

    expect(ctx._users[0]?.shareUpdateChannel).toBe('email')
    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: 'owner_1',
      event: 'share_update_channel_updated',
      properties: { channel: 'email' },
    })
  })

  it('resolveShareNotifyDelivery falls back from push to email without tokens', () => {
    const delivery = resolveShareNotifyDelivery({
      channel: 'push',
      user: ownerUser,
      resendConfigured: true,
    })
    expect(delivery).toEqual({ sendPush: false, sendEmail: true })
  })

  it('resolveShareNotifyDelivery falls back from email to push without resend', () => {
    const delivery = resolveShareNotifyDelivery({
      channel: 'email',
      user: { ...ownerUser, expoNotificationTokens: ['ExponentPushToken[abc]'] },
      resendConfigured: false,
    })
    expect(delivery).toEqual({ sendPush: true, sendEmail: false })
  })

  it('flush sends email when channel is email and resend is configured', async () => {
    const ctx = baseFixture()
    const previousResendKey = process.env.RESEND_API_KEY
    process.env.RESEND_API_KEY = 'test-key'
    ctx._users[0] = { ...ownerUser, shareUpdateChannel: 'email' }
    const flushAt = Date.now()
    ctx._taskShareNotifyDebounces.push({
      _id: 'debounce_1',
      ownerUserId: 'owner_1',
      taskId: 'task_1',
      flushAt,
      fieldEditCount: 1,
      attachmentAddCount: 0,
      attachmentRemoveCount: 0,
      myDoneCount: 0,
      myDoneClearCount: 0,
      placeCount: 0,
    })

    await flushShareUpdateNotifyHandler(ctx as any, {
      ownerUserId: 'owner_1',
      taskId: 'task_1' as Id<'tasks'>,
      flushAt,
    })

    const emailCall = find(ctx._scheduled, (item) => get(item.payload, 'toEmail') === 'owner@example.com')
    const pushCall = find(ctx._scheduled, (item) => get(item.payload, 'userId') === 'owner_1')
    expect(emailCall).toBeDefined()
    expect(pushCall).toBeUndefined()
    if (previousResendKey === undefined) {
      delete process.env.RESEND_API_KEY
    } else {
      process.env.RESEND_API_KEY = previousResendKey
    }
  })

  it('flush warns when neither push nor email can deliver', async () => {
    const ctx = baseFixture()
    const previousResendKey = process.env.RESEND_API_KEY
    delete process.env.RESEND_API_KEY
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const flushAt = Date.now()
    ctx._taskShareNotifyDebounces.push({
      _id: 'debounce_1',
      ownerUserId: 'owner_1',
      taskId: 'task_1',
      flushAt,
      fieldEditCount: 1,
      attachmentAddCount: 0,
      attachmentRemoveCount: 0,
      myDoneCount: 0,
      myDoneClearCount: 0,
      placeCount: 0,
    })

    await flushShareUpdateNotifyHandler(ctx as any, {
      ownerUserId: 'owner_1',
      taskId: 'task_1' as Id<'tasks'>,
      flushAt,
    })

    expect(ctx._scheduled).toHaveLength(0)
    expect(warnSpy).toHaveBeenCalledWith(
      'share_update_notify_undeliverable',
      expect.objectContaining({ ownerUserId: 'owner_1', taskId: 'task_1', channel: 'push' }),
    )
    if (previousResendKey === undefined) {
      delete process.env.RESEND_API_KEY
    } else {
      process.env.RESEND_API_KEY = previousResendKey
    }
  })

  it('share and unshare do not enqueue owner notify debounces', async () => {
    const ctx = baseFixture()
    ctx._taskMemberships.length = 0

    await shareToContactHandler(ctx as any, { taskId: 'task_1', contactId: 'contact_1' as Id<'contacts'> }, ownerUser)
    await unshareFromContactHandler(
      ctx as any,
      { taskId: 'task_1', contactId: 'contact_1' as Id<'contacts'> },
      ownerUser,
    )

    expect(ctx._taskShareNotifyDebounces).toHaveLength(0)
  })

  it('owner update and attachment handlers do not enqueue notify', async () => {
    const ctx = baseFixture()
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team_origin'])
    vi.spyOn(taskAttachments, 'listAttachmentsForTask').mockResolvedValue([])
    vi.spyOn(taskAttachments, 'assertUserCanAttachStorageIds').mockResolvedValue(undefined)
    vi.spyOn(taskAttachments, 'insertAttachmentRowsForTask').mockResolvedValue([])
    vi.spyOn(taskAttachments, 'syncTaskImageStorageIdMirror').mockResolvedValue(undefined)

    await updateForUserInner(ctx as any, ownerUser, {
      taskId: 'task_1',
      title: 'Owner edit',
    })

    await addAttachmentsForUser(ctx as any, ownerUser, {
      taskId: 'task_1',
      storageIds: ['storage_1' as Id<'_storage'>],
    })

    expect(ctx._taskShareNotifyDebounces).toHaveLength(0)
  })

  it('delegate attachment add/remove writes history and debounce', async () => {
    const ctx = baseFixture()
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team_place'])
    const attachment = {
      _id: 'att_1' as Id<'taskAttachments'>,
      taskId: 'task_1' as Id<'tasks'>,
      storageId: 'storage_1' as Id<'_storage'>,
      kind: 'file' as const,
      contentType: 'application/pdf',
      fileName: 'file.pdf',
      sizeBytes: 100,
      sortOrder: 0,
      createdAt: 1,
      _creationTime: 1,
    }
    vi.spyOn(taskAttachments, 'listAttachmentsForTask')
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([attachment])
      .mockResolvedValueOnce([attachment])
    vi.spyOn(taskAttachments, 'assertUserCanAttachStorageIds').mockResolvedValue(undefined)
    vi.spyOn(taskAttachments, 'insertAttachmentRowsForTask').mockResolvedValue([])
    vi.spyOn(taskAttachments, 'syncTaskImageStorageIdMirror').mockResolvedValue(undefined)
    vi.spyOn(taskAttachments, 'removeTaskAttachmentById').mockResolvedValue(attachment)

    await addAttachmentsForUser(ctx as any, recipientUser, {
      taskId: 'task_1',
      storageIds: ['storage_1' as Id<'_storage'>, 'storage_2' as Id<'_storage'>],
    })

    await removeAttachmentForUser(ctx as any, recipientUser, {
      taskId: 'task_1',
      attachmentId: 'att_1' as Id<'taskAttachments'>,
    })

    expect(find(ctx._taskShareHistory, (row) => row.eventType === 'attachment_add')).toMatchObject({
      metadata: { count: 2 },
    })
    expect(find(ctx._taskShareHistory, (row) => row.eventType === 'attachment_remove')).toBeDefined()
    expect(ctx._taskShareNotifyDebounces[0]).toMatchObject({
      attachmentAddCount: 2,
      attachmentRemoveCount: 1,
    })
  })

  it('field_edit and attachment_add notify counts match history entries', async () => {
    const ctx = baseFixture()
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team_place'])
    vi.spyOn(taskAttachments, 'listAttachmentsForTask').mockResolvedValue([])
    vi.spyOn(taskAttachments, 'assertUserCanAttachStorageIds').mockResolvedValue(undefined)
    vi.spyOn(taskAttachments, 'insertAttachmentRowsForTask').mockResolvedValue([])
    vi.spyOn(taskAttachments, 'syncTaskImageStorageIdMirror').mockResolvedValue(undefined)

    await updateForUserInner(ctx as any, recipientUser, {
      taskId: 'task_1',
      title: 'Updated title',
      description: 'Updated description',
    })

    await addAttachmentsForUser(ctx as any, recipientUser, {
      taskId: 'task_1',
      storageIds: ['storage_1' as Id<'_storage'>, 'storage_2' as Id<'_storage'>, 'storage_3' as Id<'_storage'>],
    })

    const fieldEditHistory = filter(ctx._taskShareHistory, (row) => row.eventType === 'field_edit')
    expect(fieldEditHistory).toHaveLength(2)
    expect(ctx._taskShareNotifyDebounces[0]?.fieldEditCount).toBe(2)
    expect(ctx._taskShareNotifyDebounces[0]?.attachmentAddCount).toBe(3)
  })

  it('merges duplicate debounce rows instead of throwing', async () => {
    const ctx = baseFixture()
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    ctx._taskShareNotifyDebounces.push(
      {
        _id: 'debounce_1',
        ownerUserId: 'owner_1',
        taskId: 'task_1',
        flushAt: now + 1000,
        fieldEditCount: 2,
        attachmentAddCount: 0,
        attachmentRemoveCount: 0,
        myDoneCount: 0,
        myDoneClearCount: 0,
        placeCount: 0,
      },
      {
        _id: 'debounce_2',
        ownerUserId: 'owner_1',
        taskId: 'task_1',
        flushAt: now + 2000,
        fieldEditCount: 1,
        attachmentAddCount: 3,
        attachmentRemoveCount: 0,
        myDoneCount: 0,
        myDoneClearCount: 0,
        placeCount: 0,
      },
    )

    await enqueueShareUpdateNotify(ctx as any, {
      ownerUserId: 'owner_1',
      taskId: 'task_1' as Id<'tasks'>,
      eventType: 'my_done',
    })

    expect(ctx._taskShareNotifyDebounces).toHaveLength(1)
    expect(ctx._taskShareNotifyDebounces[0]).toMatchObject({
      fieldEditCount: 3,
      attachmentAddCount: 3,
      myDoneCount: 1,
      flushAt: now + SHARE_UPDATE_DEBOUNCE_MS,
    })
  })

  it('debounce batches multiple delegate events before flush', async () => {
    const ctx = baseFixture()
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)

    await enqueueShareUpdateNotify(ctx as any, {
      ownerUserId: 'owner_1',
      taskId: 'task_1' as Id<'tasks'>,
      eventType: 'field_edit',
    })
    await enqueueShareUpdateNotify(ctx as any, {
      ownerUserId: 'owner_1',
      taskId: 'task_1' as Id<'tasks'>,
      eventType: 'attachment_add',
    })

    expect(ctx._taskShareNotifyDebounces).toHaveLength(1)
    expect(ctx._taskShareNotifyDebounces[0]).toMatchObject({
      fieldEditCount: 1,
      attachmentAddCount: 1,
      flushAt: now + SHARE_UPDATE_DEBOUNCE_MS,
    })
    expect(ctx.scheduler.runAfter).toHaveBeenCalledTimes(2)
    expect(ctx._scheduled[0]?.delay).toBe(SHARE_UPDATE_DEBOUNCE_MS)
  })

  it('stale flush job no-ops when debounce window was extended', async () => {
    const ctx = baseFixture()
    const flushAt = Date.now() + SHARE_UPDATE_DEBOUNCE_MS
    ctx._taskShareNotifyDebounces.push({
      _id: 'debounce_1',
      ownerUserId: 'owner_1',
      taskId: 'task_1',
      flushAt: flushAt + 1000,
      fieldEditCount: 2,
      attachmentAddCount: 0,
      attachmentRemoveCount: 0,
      myDoneCount: 0,
      myDoneClearCount: 0,
      placeCount: 0,
    })

    await flushShareUpdateNotifyHandler(ctx as any, {
      ownerUserId: 'owner_1',
      taskId: 'task_1' as Id<'tasks'>,
      flushAt,
    })

    expect(ctx._taskShareNotifyDebounces).toHaveLength(1)
    expect(ctx.scheduler.runAfter).not.toHaveBeenCalled()
  })

  it('flush sends grouped summary without description text', async () => {
    const ctx = baseFixture()
    ctx._users[0] = { ...ownerUser, expoNotificationTokens: ['ExponentPushToken[abc]'] }
    const flushAt = Date.now()
    ctx._taskShareNotifyDebounces.push({
      _id: 'debounce_1',
      ownerUserId: 'owner_1',
      taskId: 'task_1',
      flushAt,
      fieldEditCount: 2,
      attachmentAddCount: 1,
      attachmentRemoveCount: 0,
      myDoneCount: 1,
      myDoneClearCount: 0,
      placeCount: 0,
    })

    const summary = buildShareUpdateSummaryBody({
      fieldEditCount: 2,
      attachmentAddCount: 1,
      attachmentRemoveCount: 0,
      myDoneCount: 1,
      myDoneClearCount: 0,
      placeCount: 0,
    })
    expect(summary).not.toMatch(/description/i)
    expect(summary).toContain('2 field updates')

    await flushShareUpdateNotifyHandler(ctx as any, {
      ownerUserId: 'owner_1',
      taskId: 'task_1' as Id<'tasks'>,
      flushAt,
    })

    expect(ctx._taskShareNotifyDebounces).toHaveLength(0)
    const pushCall = find(ctx._scheduled, (item) => get(item.payload, 'title') === 'Shared task')
    expect(pushCall?.payload).toMatchObject({
      body: summary,
      data: { taskId: 'task_1', type: 'share_update' },
    })
  })

  it('delegate field edit writes history and schedules notify per changed field', async () => {
    const ctx = baseFixture()
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team_place'])

    await updateForUserInner(ctx as any, recipientUser, {
      taskId: 'task_1',
      title: 'Updated by delegate',
      description: 'New description',
    })

    const fieldEdits = filter(ctx._taskShareHistory, (row) => row.eventType === 'field_edit')
    expect(fieldEdits).toHaveLength(2)
    expect(ctx._taskShareNotifyDebounces[0]?.fieldEditCount).toBe(2)
  })

  it('place writes history and schedules notify', async () => {
    const ctx = baseFixture()

    await placeMembershipHandler(ctx as any, { taskId: 'task_1', teamId: 'team_place' }, recipientUser)

    expect(find(ctx._taskShareHistory, (row) => row.eventType === 'place')).toBeDefined()
    expect(ctx._taskShareNotifyDebounces[0]?.placeCount).toBe(1)
  })
})
