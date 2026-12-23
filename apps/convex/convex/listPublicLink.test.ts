import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { find, get, keys, map } from 'lodash'
import type { Doc } from './_generated/dataModel'
import * as productAnalytics from './lib/productAnalytics'
import { generateInviteToken } from './lib/contactTokens'
import { getPublicListByTokenHandler, setListPublicLinkHandler } from './lib/listPublicLink'

type TableRow = Record<string, unknown> & { _id: string }

const createMockCtx = (tables: { users?: TableRow[]; teams?: TableRow[]; tasks?: TableRow[]; tags?: TableRow[] }) => {
  const users = [...(tables.users ?? [])]
  const teams = [...(tables.teams ?? [])]
  const tasks = [...(tables.tasks ?? [])]
  const tags = [...(tables.tags ?? [])]

  const tableRows = (table: 'users' | 'teams' | 'tasks' | 'tags'): TableRow[] => {
    if (table === 'users') return users
    if (table === 'teams') return teams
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
      query: (table: 'users' | 'teams' | 'tasks' | 'tags') => ({
        withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => ({
          collect: async () => matchIndex(tableRows(table), indexFn),
          unique: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
          first: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
        }),
      }),
      get: async (id: string) => {
        for (const table of ['teams', 'tasks', 'users', 'tags'] as const) {
          const row = find(tableRows(table), (item) => item._id === id)
          if (row) return row
        }
        return null
      },
      patch: async (id: string, patch: Record<string, unknown>) => {
        const rows = tableRows('teams')
        const idx = rows.findIndex((row) => row._id === id)
        if (idx >= 0) {
          rows[idx] = { ...rows[idx], ...patch }
        }
      },
    },
    scheduler: {
      runAfter: vi.fn(),
    },
    _teams: teams,
    _tasks: tasks,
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
  name: 'Work List',
  orgId: 'org_1',
  memberIds: [],
  ownerIds: ['owner_1'],
  isActive: true,
  isDeletable: true,
}

const baseTask = {
  _id: 'task_1',
  title: 'Origin task',
  description: 'Details',
  status: 'active',
  priority: 'High',
  ownerId: 'owner_1',
  teamId: 'team_1',
  tagIds: ['tag_active'],
  dueTime: 1_700_000_000_000,
}

const baseFixture = () =>
  createMockCtx({
    users: [ownerUser],
    teams: [{ ...baseTeam }],
    tasks: [
      { ...baseTask },
      { ...baseTask, _id: 'task_2', title: 'Archived', status: 'archived' },
      { ...baseTask, _id: 'task_3', title: 'Other list', teamId: 'team_other' },
    ],
    tags: [
      {
        _id: 'tag_active',
        title: 'Work',
        color: 'blue',
        status: 'active',
        ownerId: 'owner_1',
        teamId: 'team_1',
      },
    ],
  })

describe('listPublicLink', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
  })

  it('owner enable mints token and emits list_public_link_updated', async () => {
    const ctx = baseFixture()

    const result = await setListPublicLinkHandler(ctx as any, { teamId: 'team_1', isPublic: true }, ownerUser)

    expect(result.isPublic).toBe(true)
    expect(result.publicUrl).toMatch(/^https?:\/\/.+\/l\//)
    expect(ctx._teams[0]?.isPublic).toBe(true)
    expect(typeof ctx._teams[0]?.publicToken).toBe('string')

    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: 'owner_1',
      event: 'list_public_link_updated',
      properties: {
        team_id: 'team_1',
        is_public: true,
      },
    })
  })

  it('owner disable clears token and invalidates link', async () => {
    const ctx = baseFixture()
    const token = generateInviteToken()
    ctx._teams[0] = { ...baseTeam, isPublic: true, publicToken: token }

    const result = await setListPublicLinkHandler(ctx as any, { teamId: 'team_1', isPublic: false }, ownerUser)

    expect(result).toEqual({ isPublic: false, publicUrl: null })
    expect(ctx._teams[0]?.publicToken).toBeUndefined()
    expect(await getPublicListByTokenHandler(ctx as any, token)).toBeNull()
  })

  it('re-enable remints a new token', async () => {
    const ctx = baseFixture()
    const first = await setListPublicLinkHandler(ctx as any, { teamId: 'team_1', isPublic: true }, ownerUser)
    const firstToken = ctx._teams[0]?.publicToken as string

    await setListPublicLinkHandler(ctx as any, { teamId: 'team_1', isPublic: false }, ownerUser)
    await setListPublicLinkHandler(ctx as any, { teamId: 'team_1', isPublic: true }, ownerUser)
    const secondToken = ctx._teams[0]?.publicToken as string

    expect(secondToken).not.toBe(firstToken)
    expect(await getPublicListByTokenHandler(ctx as any, firstToken)).toBeNull()
    expect(await getPublicListByTokenHandler(ctx as any, secondToken)).not.toBeNull()
    expect(first.publicUrl).not.toBeUndefined()
  })

  it('anonymous read returns list name and origin active tasks only', async () => {
    const ctx = baseFixture()
    const token = generateInviteToken()
    ctx._teams[0] = { ...baseTeam, isPublic: true, publicToken: token }

    const view = await getPublicListByTokenHandler(ctx as any, token)

    expect(view?.name).toBe('Work List')
    expect(map(view?.tasks ?? [], 'title')).toEqual(['Origin task'])
    expect(keys(view ?? {})).toEqual(['name', 'tasks'])
    expect(keys(view?.tasks?.[0] ?? {})).toEqual(['title', 'description', 'tags', 'dueTime', 'endTime'])
  })

  it('anonymous read includes extra origin active rows and subtasks on the list', async () => {
    const ctx = baseFixture()
    const token = generateInviteToken()
    ctx._teams[0] = { ...baseTeam, isPublic: true, publicToken: token }
    ctx._tasks.push(
      { ...baseTask, _id: 'task_extra', title: 'Extra origin row' },
      { ...baseTask, _id: 'task_child', title: 'Child on list', parentId: 'task_1' },
    )

    const view = await getPublicListByTokenHandler(ctx as any, token)

    const titles = map(view?.tasks ?? [], 'title')

    expect(titles).toHaveLength(3)
    expect(titles).toContain('Origin task')
    expect(titles).toContain('Child on list')
    expect(titles).toContain('Extra origin row')
  })

  it('returns null for archived public list', async () => {
    const ctx = baseFixture()
    const token = generateInviteToken()
    ctx._teams[0] = { ...baseTeam, isPublic: true, publicToken: token, isActive: false }

    expect(await getPublicListByTokenHandler(ctx as any, token)).toBeNull()
  })

  it('rejects non-owner toggle', async () => {
    const ctx = baseFixture()
    const otherUser = { ...ownerUser, _id: 'other_1' } as Doc<'users'>

    await expect(setListPublicLinkHandler(ctx as any, { teamId: 'team_1', isPublic: true }, otherUser)).rejects.toThrow(
      'Access denied',
    )
  })
})
