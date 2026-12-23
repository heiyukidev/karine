import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { filter, find, get } from 'lodash'
import type { Doc, Id } from './_generated/dataModel'
import * as auth from './lib/auth'
import * as productAnalytics from './lib/productAnalytics'
import {
  copyParentMembershipsToChild,
  getMembershipSummaryForTask,
  getShareStateForTaskHandler,
  placeMembershipHandler,
  shareToContactHandler,
  toggleMyDoneHandler,
  unshareFromContactHandler,
} from './taskSharing'
import { markAsCompletedForUserInner, updateForUserInner } from './lib/taskWrite'
import { updateForCurrentUserHandler } from './tasks'
import { collectDescendantTaskIds } from './lib/taskShare'
import { loadPlacedMembershipTasksForTeams, loadSharedInboxTasksForUser, unionTasksById } from './lib/taskShareAuthz'

type TableName =
  | 'contacts'
  | 'users'
  | 'tasks'
  | 'taskMemberships'
  | 'taskShareHistory'
  | 'taskShareNotifyDebounces'
  | 'teams'
  | 'teamMemberLinks'
  | 'tags'
  | 'activity'

type TableRow = Record<string, unknown> & { _id: string }

const createMockCtx = (tables: {
  contacts?: TableRow[]
  users?: TableRow[]
  tasks?: TableRow[]
  taskMemberships?: TableRow[]
  taskShareHistory?: TableRow[]
  taskShareNotifyDebounces?: TableRow[]
  teams?: TableRow[]
  teamMemberLinks?: TableRow[]
  tags?: TableRow[]
}) => {
  const contacts = [...(tables.contacts ?? [])]
  const users = [...(tables.users ?? [])]
  const tasks = [...(tables.tasks ?? [])]
  const taskMemberships = [...(tables.taskMemberships ?? [])]
  const taskShareHistory = [...(tables.taskShareHistory ?? [])]
  const taskShareNotifyDebounces = [...(tables.taskShareNotifyDebounces ?? [])]
  const teams = [...(tables.teams ?? [])]
  const teamMemberLinks = [...(tables.teamMemberLinks ?? [])]
  const tags = [...(tables.tags ?? [])]
  const activity: TableRow[] = []

  const tableRows = (table: TableName): TableRow[] => {
    if (table === 'contacts') return contacts
    if (table === 'users') return users
    if (table === 'tasks') return tasks
    if (table === 'teams') return teams
    if (table === 'teamMemberLinks') return teamMemberLinks
    if (table === 'tags') return tags
    if (table === 'activity') return activity
    if (table === 'taskShareHistory') return taskShareHistory
    if (table === 'taskShareNotifyDebounces') return taskShareNotifyDebounces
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
        withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
          const range = {
            collect: async () => matchIndex(tableRows(table), indexFn),
            unique: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
            first: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
            order: () => range,
          }
          return range
        },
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
          'tags',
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
          'tags',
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
          'tags',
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
      runAfter: vi.fn(async (_delay: number, _fn: unknown, payload: unknown) => {
        scheduled.push(payload)
      }),
    },
    _contacts: contacts,
    _users: users,
    _tasks: tasks,
    _taskMemberships: taskMemberships,
    _teams: teams,
    _tags: tags,
    _activity: activity,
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

const baseFixture = () => {
  const ctx = createMockCtx({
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
    taskMemberships: [],
  })

  return ctx
}

describe('taskSharing', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('share to contact outside origin List lands in Shared Inbox', async () => {
    const ctx = baseFixture()

    await shareToContactHandler(ctx as any, { taskId: 'task_1', contactId: 'contact_1' as Id<'contacts'> }, ownerUser)

    expect(ctx._taskMemberships).toHaveLength(1)
    expect(ctx._taskMemberships[0]).toMatchObject({
      taskId: 'task_1',
      userId: 'recipient_1',
      teamId: null,
      source: 'direct',
    })

    const inboxTasks = await loadSharedInboxTasksForUser(ctx as any, 'recipient_1')
    expect(inboxTasks.map((task) => task._id)).toEqual(['task_1'])
  })

  it('owner who left the List cannot share the task', async () => {
    const ctx = baseFixture()
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue([])

    await expect(
      shareToContactHandler(ctx as any, { taskId: 'task_1', contactId: 'contact_1' as Id<'contacts'> }, ownerUser),
    ).rejects.toThrow('Access denied')
    expect(ctx._taskMemberships).toHaveLength(0)
  })

  it('place moves membership into List filters', async () => {
    const ctx = baseFixture()
    ctx._taskMemberships.push({
      _id: 'membership_1',
      taskId: 'task_1',
      userId: 'recipient_1',
      teamId: null,
      grantedByUserId: 'owner_1',
      grantedAt: Date.now(),
      source: 'direct',
    })

    await placeMembershipHandler(ctx as any, { taskId: 'task_1', teamId: 'team_place' }, recipientUser)

    expect(ctx._taskMemberships[0]?.teamId).toBe('team_place')

    const inboxTasks = await loadSharedInboxTasksForUser(ctx as any, 'recipient_1')
    expect(inboxTasks).toHaveLength(0)

    const placedTasks = await loadPlacedMembershipTasksForTeams(ctx as any, 'recipient_1', ['team_place'])
    expect(placedTasks.map((task) => task._id)).toEqual(['task_1'])
  })

  it('recipient cannot complete a shared task', async () => {
    const ctx = baseFixture()
    ctx._taskMemberships.push({
      _id: 'membership_1',
      taskId: 'task_1',
      userId: 'recipient_1',
      teamId: 'team_place',
      grantedByUserId: 'owner_1',
      grantedAt: Date.now(),
      source: 'direct',
    })

    await expect(markAsCompletedForUserInner(ctx as any, recipientUser, { taskId: 'task_1' })).rejects.toThrow(
      'Access denied',
    )
  })

  it('owner sees membership N/M counts', async () => {
    const ctx = baseFixture()
    ctx._taskMemberships.push(
      {
        _id: 'membership_1',
        taskId: 'task_1',
        userId: 'recipient_1',
        teamId: null,
        grantedByUserId: 'owner_1',
        grantedAt: Date.now(),
        source: 'direct',
        myDoneAt: Date.now(),
      },
      {
        _id: 'membership_2',
        taskId: 'task_1',
        userId: 'recipient_2',
        teamId: null,
        grantedByUserId: 'owner_1',
        grantedAt: Date.now(),
        source: 'direct',
      },
    )

    const task = ctx._tasks[0] as Doc<'tasks'>
    const summary = await getMembershipSummaryForTask(ctx as any, task)

    expect(summary).toEqual({ totalCount: 2, myDoneCount: 1 })
  })

  it('toggle my-Done updates membership row', async () => {
    const ctx = baseFixture()
    ctx._taskMemberships.push({
      _id: 'membership_1',
      taskId: 'task_1',
      userId: 'recipient_1',
      teamId: null,
      grantedByUserId: 'owner_1',
      grantedAt: Date.now(),
      source: 'direct',
    })

    const result = await toggleMyDoneHandler(ctx as any, { taskId: 'task_1', myDone: true }, recipientUser)

    expect(result.myDoneAt).not.toBeNull()
    expect(ctx._taskMemberships[0]?.myDoneAt).toBeDefined()
  })

  it('share cascades memberships to descendant tasks', async () => {
    const ctx = baseFixture()
    ctx._tasks.push({
      _id: 'task_child',
      title: 'Child task',
      status: 'active',
      priority: 'Neutral',
      ownerId: 'owner_1',
      teamId: 'team_origin',
      parentId: 'task_1',
    })

    const subtreeIds = await collectDescendantTaskIds(ctx as any, 'task_1' as Id<'tasks'>)
    expect(subtreeIds).toEqual(['task_1', 'task_child'])

    await shareToContactHandler(ctx as any, { taskId: 'task_1', contactId: 'contact_1' as Id<'contacts'> }, ownerUser)

    expect(ctx._taskMemberships).toHaveLength(2)
    const directMembership = find(ctx._taskMemberships, (row) => row.taskId === 'task_1')
    const childMembership = find(ctx._taskMemberships, (row) => row.taskId === 'task_child')
    expect(directMembership).toMatchObject({ source: 'direct', teamId: null })
    expect(childMembership).toMatchObject({ source: 'subtree_inherit', teamId: null })
  })

  it('unshare cascades membership removal to descendants', async () => {
    const ctx = baseFixture()
    ctx._tasks.push({
      _id: 'task_child',
      title: 'Child task',
      status: 'active',
      priority: 'Neutral',
      ownerId: 'owner_1',
      teamId: 'team_origin',
      parentId: 'task_1',
    })
    ctx._taskMemberships.push(
      {
        _id: 'membership_parent',
        taskId: 'task_1',
        userId: 'recipient_1',
        teamId: null,
        grantedByUserId: 'owner_1',
        grantedAt: Date.now(),
        source: 'direct',
      },
      {
        _id: 'membership_child',
        taskId: 'task_child',
        userId: 'recipient_1',
        teamId: null,
        grantedByUserId: 'owner_1',
        grantedAt: Date.now(),
        source: 'subtree_inherit',
      },
    )

    const result = await unshareFromContactHandler(
      ctx as any,
      { taskId: 'task_1', contactId: 'contact_1' as Id<'contacts'> },
      ownerUser,
    )

    expect(result.removedMembershipCount).toBe(2)
    expect(ctx._taskMemberships).toHaveLength(0)
  })

  it('copyParentMembershipsToChild inherits parent memberships', async () => {
    const ctx = baseFixture()
    ctx._taskMemberships.push({
      _id: 'membership_1',
      taskId: 'task_1',
      userId: 'recipient_1',
      teamId: 'team_place',
      grantedByUserId: 'owner_1',
      grantedAt: Date.now(),
      source: 'direct',
    })

    await copyParentMembershipsToChild(ctx as any, 'task_1' as Id<'tasks'>, 'task_child' as Id<'tasks'>)

    expect(ctx._taskMemberships).toHaveLength(2)
    expect(ctx._taskMemberships[1]).toMatchObject({
      taskId: 'task_child',
      userId: 'recipient_1',
      teamId: 'team_place',
      source: 'subtree_inherit',
    })
  })

  it('same-list share places membership immediately on shared team', async () => {
    const ctx = baseFixture()
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team_origin', 'team_place'])

    await shareToContactHandler(ctx as any, { taskId: 'task_1', contactId: 'contact_1' as Id<'contacts'> }, ownerUser)

    expect(ctx._taskMemberships[0]?.teamId).toBe('team_origin')
    const inboxTasks = await loadSharedInboxTasksForUser(ctx as any, 'recipient_1')
    expect(inboxTasks).toHaveLength(0)
  })

  it('re-share upserts existing membership instead of duplicating', async () => {
    const ctx = baseFixture()
    const originalGrantedAt = Date.now() - 60_000
    ctx._taskMemberships.push({
      _id: 'membership_1',
      taskId: 'task_1',
      userId: 'recipient_1',
      teamId: null,
      grantedByUserId: 'owner_1',
      grantedAt: originalGrantedAt,
      source: 'direct',
    })

    const result = await shareToContactHandler(
      ctx as any,
      { taskId: 'task_1', contactId: 'contact_1' as Id<'contacts'> },
      ownerUser,
    )

    expect(result.sharedTaskCount).toBe(0)
    expect(ctx._taskMemberships).toHaveLength(1)
    expect(ctx._taskMemberships[0]?.grantedAt).toBeGreaterThan(originalGrantedAt)
  })

  it('shared inbox memberships are excluded from placed list queries', async () => {
    const ctx = baseFixture()
    ctx._taskMemberships.push({
      _id: 'membership_1',
      taskId: 'task_1',
      userId: 'recipient_1',
      teamId: null,
      grantedByUserId: 'owner_1',
      grantedAt: Date.now(),
      source: 'direct',
    })

    const inboxTasks = await loadSharedInboxTasksForUser(ctx as any, 'recipient_1')
    const placedTasks = await loadPlacedMembershipTasksForTeams(ctx as any, 'recipient_1', [
      'team_place',
      'team_origin',
    ])

    expect(inboxTasks.map((task) => task._id)).toEqual(['task_1'])
    expect(placedTasks).toHaveLength(0)
  })

  it('unionTasksById dedupes same-list origin and membership tasks', () => {
    const sharedTask = {
      _id: 'task_1',
      title: 'Shared task',
      teamId: 'team_origin',
    } as Doc<'tasks'>

    const deduped = unionTasksById([sharedTask], [sharedTask])
    expect(deduped).toHaveLength(1)
    expect(deduped[0]?._id).toBe('task_1')
  })

  describe('delegate update allowlist', () => {
    const delegateFixture = () => {
      const ctx = baseFixture()
      ctx._taskMemberships.push({
        _id: 'membership_1',
        taskId: 'task_1',
        userId: 'recipient_1',
        teamId: 'team_place',
        grantedByUserId: 'owner_1',
        grantedAt: Date.now(),
        source: 'direct',
      })
      ctx._tags.push(
        {
          _id: 'tag_recipient',
          title: 'Mine',
          status: 'active',
          teamId: 'team_place',
          ownerId: 'recipient_1',
        },
        {
          _id: 'tag_owner',
          title: 'OwnerTag',
          status: 'active',
          teamId: 'team_origin',
          ownerId: 'owner_1',
        },
      )
      vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team_place'])
      return ctx
    }

    it('allows delegate to set own tags via tagIds', async () => {
      const ctx = delegateFixture()

      await updateForUserInner(ctx as any, recipientUser, {
        taskId: 'task_1',
        tagIds: ['tag_recipient'],
      })

      expect(ctx._tasks[0]?.tagIds).toEqual(['tag_recipient'])
    })

    it('rejects delegate setting another users tag via tagIds', async () => {
      const ctx = delegateFixture()

      await expect(
        updateForUserInner(ctx as any, recipientUser, {
          taskId: 'task_1',
          tagIds: ['tag_owner'],
        }),
      ).rejects.toThrow('Access denied')
    })

    it('rejects delegate NLP title path that derives another users tag', async () => {
      const ctx = delegateFixture()
      ctx._tags.push({
        _id: 'tag_foreign',
        title: 'SharedLabel',
        status: 'active',
        teamId: 'team_place',
        ownerId: 'owner_1',
      })

      await expect(
        updateForUserInner(ctx as any, recipientUser, {
          taskId: 'task_1',
          title: '#SharedLabel updated title',
        }),
      ).rejects.toThrow('Access denied')
    })

    it('allows delegate NLP title path with own tag', async () => {
      const ctx = delegateFixture()

      await updateForUserInner(ctx as any, recipientUser, {
        taskId: 'task_1',
        title: '#Mine updated title',
      })

      expect(ctx._tasks[0]?.title).toBe('updated title')
      expect(ctx._tasks[0]?.tagIds).toEqual(['tag_recipient'])
    })
  })

  it('exposes getShareStateForTask on the public Convex api', async () => {
    const { api } = await import('./_generated/api.js')
    const { getFunctionName } = await import('convex/server')
    expect(getFunctionName(api.taskSharing.getShareStateForTask)).toBe('taskSharing:getShareStateForTask')
  })

  it('getShareStateForTask returns owner share state with delegate counts', async () => {
    const ctx = baseFixture()
    ctx._taskMemberships.push(
      {
        _id: 'membership_1',
        taskId: 'task_1',
        userId: 'recipient_1',
        teamId: null,
        grantedByUserId: 'owner_1',
        grantedAt: Date.now(),
        source: 'direct',
        myDoneAt: Date.now(),
      },
      {
        _id: 'membership_2',
        taskId: 'task_1',
        userId: 'recipient_2',
        teamId: null,
        grantedByUserId: 'owner_1',
        grantedAt: Date.now(),
        source: 'direct',
      },
    )

    const state = await getShareStateForTaskHandler(ctx as any, { taskId: 'task_1' }, ownerUser)

    expect(state).toMatchObject({
      isOwner: true,
      myDoneCount: 1,
      totalDelegateCount: 2,
      canDelegateEdit: false,
    })
    expect(state?.memberships).toHaveLength(2)
  })

  it('getShareStateForTask returns null for unauthorized readers', async () => {
    const ctx = baseFixture()
    const outsider = {
      ...recipientUser,
      _id: 'outsider_1',
      clerkId: 'clerk_outsider',
    } as Doc<'users'>

    const state = await getShareStateForTaskHandler(ctx as any, { taskId: 'task_1' }, outsider)

    expect(state).toBeNull()
  })

  it('keeps the public link token from a recipient, on save and in the Shared Inbox', async () => {
    const ctx = baseFixture()
    ctx._tasks[0] = { ...ctx._tasks[0], publicToken: 'secret-token', isPublic: true }
    ctx._taskMemberships.push({
      _id: 'membership_1',
      taskId: 'task_1',
      userId: 'recipient_1',
      teamId: null,
      grantedByUserId: 'owner_1',
      grantedAt: 1,
      source: 'direct',
    })

    const saved = await updateForCurrentUserHandler(
      { ...ctx, auth: { getUserIdentity: async () => ({ subject: 'clerk_recipient' }) } } as any,
      { taskId: 'task_1', title: 'Shared task' },
    )
    const inbox = await loadSharedInboxTasksForUser(ctx as any, 'recipient_1')

    expect(saved).not.toHaveProperty('publicToken')
    expect(saved).toMatchObject({ ownerId: 'owner_1' })
    expect(inbox[0]).not.toHaveProperty('publicToken')
    expect(ctx._tasks[0]?.publicToken).toBe('secret-token')
  })

  it('keeps the public link token for the owner on save', async () => {
    const ctx = baseFixture()
    ctx._tasks[0] = { ...ctx._tasks[0], publicToken: 'secret-token', isPublic: true }

    const saved = await updateForCurrentUserHandler(
      { ...ctx, auth: { getUserIdentity: async () => ({ subject: 'clerk_owner' }) } } as any,
      { taskId: 'task_1', title: 'Owner title' },
    )

    expect(saved).toMatchObject({ publicToken: 'secret-token' })
  })
})
