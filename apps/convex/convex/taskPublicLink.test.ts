import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { find, get, keys } from 'lodash'
import type { Doc } from './_generated/dataModel'
import * as auth from './lib/auth'
import * as productAnalytics from './lib/productAnalytics'
import { generateInviteToken } from './lib/contactTokens'
import { getPublicTaskByTokenHandler, setTaskPublicLinkHandler } from './lib/taskPublicLink'

type TableRow = Record<string, unknown> & { _id: string }

const createMockCtx = (tables: { users?: TableRow[]; tasks?: TableRow[]; tags?: TableRow[] }) => {
  const users = [...(tables.users ?? [])]
  const tasks = [...(tables.tasks ?? [])]
  const tags = [...(tables.tags ?? [])]

  const tableRows = (table: 'users' | 'tasks' | 'tags'): TableRow[] => {
    if (table === 'users') return users
    if (table === 'tags') return tags
    return tasks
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
    return rows.filter((row) => constraints.every(([field, value]) => get(row, field) === value))
  }

  return {
    db: {
      normalizeId: (_table: string, id: string) => id,
      query: (table: 'users' | 'tasks' | 'tags') => ({
        withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => ({
          collect: async () => matchIndex(tableRows(table), indexFn),
          unique: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
          first: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
        }),
      }),
      get: async (id: string) => {
        for (const table of ['tasks', 'users', 'tags'] as const) {
          const row = find(tableRows(table), (item) => item._id === id)
          if (row) return row
        }
        return null
      },
      patch: async (id: string, patch: Record<string, unknown>) => {
        const rows = tableRows('tasks')
        const idx = rows.findIndex((row) => row._id === id)
        if (idx >= 0) {
          rows[idx] = { ...rows[idx], ...patch }
        }
      },
    },
    scheduler: {
      runAfter: vi.fn(),
    },
    _users: users,
    _tasks: tasks,
    _tags: tags,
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

const baseTask = {
  _id: 'task_1',
  title: 'Public task title',
  description: 'Secret description',
  status: 'active',
  priority: 'High',
  ownerId: 'owner_1',
  teamId: 'team_origin',
  tagIds: ['tag_active', 'tag_missing', 'tag_archived'],
  dueTime: 1_700_000_000_000,
  endTime: 1_700_000_360_000,
  imageStorageId: 'storage_secret',
}

const baseFixture = () =>
  createMockCtx({
    users: [ownerUser],
    tasks: [{ ...baseTask }],
    tags: [
      {
        _id: 'tag_active',
        title: 'Work',
        color: 'blue',
        status: 'active',
        ownerId: 'owner_1',
        teamId: 'team_origin',
      },
      {
        _id: 'tag_archived',
        title: 'Old',
        color: 'gray',
        status: 'archived',
        ownerId: 'owner_1',
        teamId: 'team_origin',
      },
    ],
  })

describe('taskPublicLink', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team_origin'])
  })

  it('owner who left the List cannot publish the task', async () => {
    const ctx = baseFixture()
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue([])

    await expect(setTaskPublicLinkHandler(ctx as any, { taskId: 'task_1', isPublic: true }, ownerUser)).rejects.toThrow(
      'Access denied',
    )
    expect(ctx._tasks[0]?.publicToken).toBeUndefined()
  })

  it('owner who left the List can still unpublish the task', async () => {
    const ctx = baseFixture()
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue([])
    ctx._tasks[0] = { ...baseTask, isPublic: true, publicToken: generateInviteToken() }

    const result = await setTaskPublicLinkHandler(ctx as any, { taskId: 'task_1', isPublic: false }, ownerUser)

    expect(result).toEqual({ isPublic: false, publicUrl: null })
  })

  it('owner enable mints token and emits task_public_link_updated', async () => {
    const ctx = baseFixture()

    const result = await setTaskPublicLinkHandler(ctx as any, { taskId: 'task_1', isPublic: true }, ownerUser)

    expect(result.isPublic).toBe(true)
    expect(result.publicUrl).toMatch(/^https?:\/\/.+\/p\//)
    expect(ctx._tasks[0]?.isPublic).toBe(true)
    expect(typeof ctx._tasks[0]?.publicToken).toBe('string')
    expect((ctx._tasks[0]!.publicToken as string).length).toBeGreaterThan(20)

    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: 'owner_1',
      event: 'task_public_link_updated',
      properties: {
        task_id: 'task_1',
        is_public: true,
      },
    })
  })

  it('owner disable clears token and invalidates link', async () => {
    const ctx = baseFixture()
    const token = generateInviteToken()
    ctx._tasks[0] = { ...baseTask, isPublic: true, publicToken: token }

    const result = await setTaskPublicLinkHandler(ctx as any, { taskId: 'task_1', isPublic: false }, ownerUser)

    expect(result).toEqual({ isPublic: false, publicUrl: null })
    expect(ctx._tasks[0]?.isPublic).toBe(false)
    expect(ctx._tasks[0]?.publicToken).toBeUndefined()

    expect(await getPublicTaskByTokenHandler(ctx as any, token)).toBeNull()
  })

  it('already-public enable is a no-op and keeps the same token', async () => {
    const ctx = baseFixture()
    const token = generateInviteToken()
    ctx._tasks[0] = { ...baseTask, isPublic: true, publicToken: token }

    const result = await setTaskPublicLinkHandler(ctx as any, { taskId: 'task_1', isPublic: true }, ownerUser)

    expect(result).toEqual({
      isPublic: true,
      publicUrl: expect.stringContaining(`/p/${token}`),
    })
    expect(ctx._tasks[0]?.publicToken).toBe(token)
    expect(productAnalytics.scheduleDomainEvent).not.toHaveBeenCalled()
  })

  it('re-enable remints a new token', async () => {
    const ctx = baseFixture()
    const first = await setTaskPublicLinkHandler(ctx as any, { taskId: 'task_1', isPublic: true }, ownerUser)
    const firstToken = ctx._tasks[0]?.publicToken as string

    await setTaskPublicLinkHandler(ctx as any, { taskId: 'task_1', isPublic: false }, ownerUser)
    const second = await setTaskPublicLinkHandler(ctx as any, { taskId: 'task_1', isPublic: true }, ownerUser)
    const secondToken = ctx._tasks[0]?.publicToken as string

    expect(secondToken).not.toBe(firstToken)
    expect(second.publicUrl).not.toBe(first.publicUrl)
    expect(await getPublicTaskByTokenHandler(ctx as any, firstToken)).toBeNull()
    expect(await getPublicTaskByTokenHandler(ctx as any, secondToken)).not.toBeNull()
  })

  it('anonymous read returns allowlisted fields only', async () => {
    const ctx = baseFixture()
    const token = generateInviteToken()
    ctx._tasks[0] = { ...baseTask, isPublic: true, publicToken: token }

    const view = await getPublicTaskByTokenHandler(ctx as any, token)

    expect(view).toEqual({
      title: 'Public task title',
      description: 'Secret description',
      tags: [{ title: 'Work', color: 'blue' }],
      dueTime: 1_700_000_000_000,
      endTime: 1_700_000_360_000,
    })
    expect(keys(view ?? {})).toEqual(['title', 'description', 'tags', 'dueTime', 'endTime'])
  })

  it('rejects non-owner toggle', async () => {
    const ctx = baseFixture()
    const otherUser = { ...ownerUser, _id: 'other_1' } as Doc<'users'>

    await expect(setTaskPublicLinkHandler(ctx as any, { taskId: 'task_1', isPublic: true }, otherUser)).rejects.toThrow(
      'Access denied',
    )
  })

  it('returns null for archived and deleted tasks even when public', async () => {
    const token = generateInviteToken()

    for (const status of ['archived', 'deleted'] as const) {
      const ctx = baseFixture()
      ctx._tasks[0] = { ...baseTask, status, isPublic: true, publicToken: token }

      expect(await getPublicTaskByTokenHandler(ctx as any, token)).toBeNull()
    }
  })

  it('returns null for unknown, disabled, and reminted tokens', async () => {
    const ctx = baseFixture()
    const staleToken = generateInviteToken()
    const activeToken = generateInviteToken()
    ctx._tasks[0] = { ...baseTask, isPublic: true, publicToken: activeToken }

    expect(await getPublicTaskByTokenHandler(ctx as any, staleToken)).toBeNull()
    expect(await getPublicTaskByTokenHandler(ctx as any, '')).toBeNull()

    await setTaskPublicLinkHandler(ctx as any, { taskId: 'task_1', isPublic: false }, ownerUser)
    expect(await getPublicTaskByTokenHandler(ctx as any, activeToken)).toBeNull()
  })
})
