import { describe, expect, it, vi } from 'vitest'
import { find, map, some } from 'lodash'

import type { Id } from '../_generated/dataModel'
import { createMultiTableMockCtx } from '../tasks.interactions.fixture.test'
import { resolveUser } from './auth'
import {
  ACCOUNT_DELETION_STEPS,
  ACCOUNT_DELETION_USER_ROW_STEP,
  runAccountDeletionStep,
  startAccountDeletion,
  teamSuccessor,
} from './accountDeletion'

const userId = 'user_1' as Id<'users'>
const teammate = 'user_2'

type Tables = Record<string, any[]>

const deletionCtx = (tables: Tables) => {
  const base = createMultiTableMockCtx({
    migrationFlags: [{ _id: 'flag', key: 'teamMemberLinksBackfill_v1', done: true }],
    ...tables,
  })
  return {
    ...base,
    runMutation: vi.fn(async () => null),
    scheduler: {
      runAfter: vi.fn(async (_delayMs: number, _ref: unknown, _args: Record<string, unknown>) => undefined),
    },
  }
}

type DeletionCtx = ReturnType<typeof deletionCtx>

const runToEnd = async (ctx: DeletionCtx) => {
  let step: string | null | undefined = undefined
  for (let runs = 0; step !== null; runs += 1) {
    if (runs > 500) throw new Error('account deletion did not finish')
    step = await runAccountDeletionStep(ctx as never, userId, step)
  }
}

const scheduledArgs = (ctx: DeletionCtx) => map(ctx.scheduler.runAfter.mock.calls, (call) => call[2])

const user = { _id: userId, clerkId: 'clerk_user_1' }

const personalOrg = { _id: 'org_personal', ownerIds: [userId], isActive: true }
const inbox = { _id: 'team_inbox', orgId: 'org_personal', ownerIds: [userId], memberIds: [userId] }
const sharedOrg = { _id: 'org_shared', ownerIds: [userId], isActive: true }
const sharedList = { _id: 'team_shared', orgId: 'org_shared', ownerIds: [userId], memberIds: [userId, teammate] }

const links = [
  { _id: 'link_inbox', userId, teamId: 'team_inbox' },
  { _id: 'link_shared_1', userId, teamId: 'team_shared' },
  { _id: 'link_shared_2', userId: teammate, teamId: 'team_shared' },
]

describe('teamSuccessor', () => {
  it('prefers another owner, then another member, else nobody', () => {
    expect(teamSuccessor({ ownerIds: [userId, 'o2'], memberIds: ['m1'] } as never, userId)).toBe('o2')
    expect(teamSuccessor({ ownerIds: [userId], memberIds: [userId, 'm1'] } as never, userId)).toBe('m1')
    expect(teamSuccessor({ ownerIds: [userId], memberIds: [userId] } as never, userId)).toBeNull()
  })
})

describe('account deletion', () => {
  // File release on Task delete is covered on convex-test in taskDelete.fileRelease.test.ts.
  it('deletes the personal Inbox and its Tasks', async () => {
    const ctx = deletionCtx({
      users: [user],
      orgs: [personalOrg],
      teams: [inbox],
      teamMemberLinks: [links[0]],
      tasks: [{ _id: 'task_private', ownerId: userId, teamId: 'team_inbox' }],
      taskAttachments: [{ _id: 'att_1', taskId: 'task_private', storageId: 'storage_1', sortOrder: 0 }],
      reminders: [{ _id: 'rem_task', owner: { taskId: 'task_private' }, userId }],
      taskMemberships: [{ _id: 'share_out', taskId: 'task_private', userId: teammate }],
      tags: [{ _id: 'tag_inbox', ownerId: userId, teamId: 'team_inbox' }],
      dashboards: [{ _id: 'dash', userId, orgId: 'org_personal' }],
    })

    await runToEnd(ctx)

    for (const table of [
      'users',
      'orgs',
      'teams',
      'teamMemberLinks',
      'tasks',
      'taskAttachments',
      'reminders',
      'taskMemberships',
      'tags',
      'dashboards',
    ]) {
      expect(ctx._data[table], table).toEqual([])
    }
  })

  it('moves Tasks and Tags in a shared List to the teammate and leaves the List', async () => {
    const ctx = deletionCtx({
      users: [user],
      orgs: [sharedOrg],
      teams: [sharedList],
      teamMemberLinks: [links[1], links[2]],
      tasks: [
        { _id: 'task_shared', ownerId: userId, teamId: 'team_shared' },
        { _id: 'task_theirs', ownerId: teammate, teamId: 'team_shared' },
      ],
      taskAttachments: [{ _id: 'att_shared', taskId: 'task_shared', storageId: 'storage_shared', sortOrder: 0 }],
      tags: [{ _id: 'tag_shared', ownerId: userId, teamId: 'team_shared' }],
    })

    await runToEnd(ctx)

    expect(map(ctx._data.tasks, 'ownerId')).toEqual([teammate, teammate])
    expect(ctx._data.taskAttachments).toHaveLength(1)
    expect(ctx._data.tags[0].ownerId).toBe(teammate)
    const list = find(ctx._data.teams, { _id: 'team_shared' })
    expect(list.memberIds).toEqual([teammate])
    expect(list.ownerIds).toEqual([teammate])
    expect(map(ctx._data.teamMemberLinks, 'userId')).toEqual([teammate])
    expect(find(ctx._data.orgs, { _id: 'org_shared' }).ownerIds).toEqual([teammate])
    expect(ctx._data.users).toEqual([])
  })

  it('deletes personal rows and unlinks Contacts others sent, keeping their rows', async () => {
    const ctx = deletionCtx({
      users: [user],
      habits: [{ _id: 'habit_1', ownerId: userId, orgId: 'org_personal' }],
      habitChecks: [{ _id: 'check_1', habitId: 'habit_1', at: 1 }],
      habitLinks: [{ _id: 'hlink_1', habitId: 'habit_1', taskId: 'task_x' }],
      reminders: [
        { _id: 'rem_habit', owner: { habitId: 'habit_1' }, userId },
        { _id: 'rem_on_shared_task', owner: { taskId: 'task_theirs' }, userId },
        { _id: 'rem_teammate', owner: { taskId: 'task_theirs' }, userId: teammate },
      ],
      apiKeys: [{ _id: 'key_1', userId }],
      contacts: [
        { _id: 'contact_sent', inviterUserId: userId, inviteeEmailNormalized: 'a@b.c' },
        { _id: 'contact_received', inviterUserId: teammate, inviteeEmailNormalized: 'me@x.y', inviteeUserId: userId },
      ],
      taskMemberships: [{ _id: 'share_in', taskId: 'task_theirs', userId }],
      listShareGrants: [{ _id: 'grant_in', teamId: 'team_theirs', userId }],
      googleAccounts: [{ _id: 'gacc', userId }],
      googleCalendars: [{ _id: 'gcal', userId }],
      catchUpAttentionStates: [{ _id: 'catchup', userId }],
      reviewCompletions: [{ _id: 'review', userId, kind: 'weekly' }],
    })

    await runToEnd(ctx)

    for (const table of [
      'habits',
      'habitChecks',
      'habitLinks',
      'apiKeys',
      'taskMemberships',
      'listShareGrants',
      'googleAccounts',
      'googleCalendars',
      'catchUpAttentionStates',
      'reviewCompletions',
    ]) {
      expect(ctx._data[table], table).toEqual([])
    }
    expect(map(ctx._data.reminders, '_id')).toEqual(['rem_teammate'])
    expect(ctx._data.contacts).toEqual([expect.objectContaining({ _id: 'contact_received', inviteeUserId: undefined })])
  })

  it('revokes each Google account with its push channels before deleting it, and releases unattached uploads', async () => {
    const ctx = deletionCtx({
      users: [user],
      googleAccounts: [
        { _id: 'gacc_1', userId, accountEmail: 'me@gmail.com', refresh_token: 'refresh-1' },
        { _id: 'gacc_2', userId, accountEmail: 'work@corp.com', refresh_token: 'refresh-2' },
      ],
      googleCalendars: [
        { _id: 'gcal_1', userId, googleAccountId: 'gacc_1', webhookChannelId: 'ch-1', webhookResourceId: 'res-1' },
        { _id: 'gcal_2', userId, googleAccountId: 'gacc_1' },
        { _id: 'gcal_orphan', userId, googleAccountId: 'gacc_gone' },
      ],
      taskImageUploads: [
        { _id: 'upload_1', userId, storageId: 'storage_unattached' },
        { _id: 'upload_other', userId: teammate, storageId: 'storage_theirs' },
      ],
    })

    await runToEnd(ctx)

    expect(ctx._data.googleAccounts).toEqual([])
    expect(ctx._data.googleCalendars).toEqual([])
    expect(map(ctx._data.taskImageUploads, '_id')).toEqual(['upload_other'])
    expect(scheduledArgs(ctx)).toEqual(
      expect.arrayContaining([
        { refreshToken: 'refresh-1', email: 'me@gmail.com', channels: [{ id: 'ch-1', resourceId: 'res-1' }] },
        { refreshToken: 'refresh-2', email: 'work@corp.com', channels: [] },
        { storageIds: ['storage_unattached'] },
      ]),
    )
  })

  it('names each step once, so a chain resumes at the step it left', () => {
    const names = map(ACCOUNT_DELETION_STEPS, 'name')
    expect(new Set(names).size).toBe(names.length)
    expect(names).not.toContain(ACCOUNT_DELETION_USER_ROW_STEP)
  })

  it('resumes at the named step, and moves on to the next one when it is done', async () => {
    const ctx = deletionCtx({ users: [user], reminders: [{ _id: 'rem', owner: { taskId: 'task' }, userId }] })
    const reminders = 'reminders.by_userId'
    const next = ACCOUNT_DELETION_STEPS[map(ACCOUNT_DELETION_STEPS, 'name').indexOf(reminders) + 1]!.name

    expect(await runAccountDeletionStep(ctx as never, userId, reminders)).toBe(next)
    expect(ctx._data.reminders).toEqual([])
  })

  it('starts over from the first step for a step name it no longer has', async () => {
    const ctx = deletionCtx({ users: [user] })
    expect(await runAccountDeletionStep(ctx as never, userId, 'gmailConnections')).toBe(ACCOUNT_DELETION_STEPS[1]!.name)
  })

  it('deletes the user row last', async () => {
    const ctx = deletionCtx({ users: [user] })
    const last = ACCOUNT_DELETION_STEPS[ACCOUNT_DELETION_STEPS.length - 1]!.name
    expect(await runAccountDeletionStep(ctx as never, userId, last)).toBe(ACCOUNT_DELETION_USER_ROW_STEP)
    expect(await runAccountDeletionStep(ctx as never, userId, ACCOUNT_DELETION_USER_ROW_STEP)).toBeNull()
    expect(ctx._data.users).toEqual([])
  })

  it('stops quietly when the account is already gone', async () => {
    const ctx = deletionCtx({ users: [] })
    expect(await runAccountDeletionStep(ctx as never, userId, 'habits')).toBeNull()
    expect(ctx.scheduler.runAfter).not.toHaveBeenCalled()
  })
})

describe('startAccountDeletion', () => {
  it('marks the account, schedules the chain and the Clerk delete, and is idempotent', async () => {
    const ctx = deletionCtx({ users: [{ ...user }] })

    expect(await startAccountDeletion(ctx as never, ctx._data.users[0], { deleteClerkUser: true })).toBe(true)
    expect(typeof ctx._data.users[0].deletionRequestedAt).toBe('number')
    expect(scheduledArgs(ctx)).toEqual([{ userId }, { clerkId: 'clerk_user_1' }])

    expect(await startAccountDeletion(ctx as never, ctx._data.users[0], { deleteClerkUser: false })).toBe(false)
    expect(ctx.scheduler.runAfter).toHaveBeenCalledTimes(2)
  })

  it('refuses the user everywhere resolveUser guards once deletion started', async () => {
    const ctx = deletionCtx({ users: [{ ...user, deletionRequestedAt: 1 }] })
    await expect(resolveUser(ctx)).rejects.toThrow('account_deleted')
    expect(some(ctx._data.users)).toBe(true)
  })
})
