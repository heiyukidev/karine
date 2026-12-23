import { describe, expect, it } from 'vitest'
import { every, filter, find, get } from 'lodash'
import type { Doc, Id } from '../_generated/dataModel'
import { TEAM_MEMBER_LINKS_MIGRATION_KEY } from './teamMemberLinks'
import { assertOwnerCanWriteTask, userCanReadTask } from './taskShareAuthz'

type TableRow = Record<string, unknown> & { _id: string }

const createMembershipCtx = (memberships: TableRow[]) => {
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
      query: (table: string) => ({
        withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
          const rows = table === 'taskMemberships' ? memberships : []
          return {
            first: async () => matchIndex(rows, indexFn)[0] ?? null,
          }
        },
      }),
    },
  }
}

const originTask = {
  _id: 'task_1' as Id<'tasks'>,
  ownerId: 'owner_1',
  teamId: 'team_origin',
} as Doc<'tasks'>

describe('userCanReadTask', () => {
  it('allows a List member without Task membership', async () => {
    const ctx = createMembershipCtx([])
    expect(await userCanReadTask(ctx as never, 'list_member_1', originTask, ['team_origin'])).toBe(true)
  })

  it('allows Task membership without origin List membership', async () => {
    const ctx = createMembershipCtx([{ _id: 'mem_1', taskId: 'task_1', userId: 'delegate_1', teamId: null }])
    expect(await userCanReadTask(ctx as never, 'delegate_1', originTask, ['team_other'])).toBe(true)
  })

  it('allows the owner when they are on the origin List', async () => {
    const ctx = createMembershipCtx([])
    expect(await userCanReadTask(ctx as never, 'owner_1', originTask, ['team_origin'])).toBe(true)
  })

  it('denies the owner when they are not a List member and have no Task membership', async () => {
    const ctx = createMembershipCtx([])
    expect(await userCanReadTask(ctx as never, 'owner_1', originTask, ['team_other'])).toBe(false)
  })

  it('denies a user with neither origin List membership nor Task membership', async () => {
    const ctx = createMembershipCtx([])
    expect(await userCanReadTask(ctx as never, 'stranger_1', originTask, ['team_other'])).toBe(false)
  })
})

type WriteGateRow = Record<string, unknown> & { _id: string }

const createTeamWriteGateCtx = (tables: { teams?: WriteGateRow[]; teamMemberLinks?: WriteGateRow[] }) => {
  const teams = tables.teams ?? []
  const teamMemberLinks = tables.teamMemberLinks ?? []
  const migrationFlags: WriteGateRow[] = [{ _id: 'flag_1', key: TEAM_MEMBER_LINKS_MIGRATION_KEY, done: true }]

  const matchIndex = (
    rows: WriteGateRow[],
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
    return filter(rows, (row) => every(constraints, ([field, value]) => get(row, field) === value))
  }

  return {
    db: {
      normalizeId: (_table: string, id: string) => id,
      query: (table: string) => ({
        withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
          const rows =
            table === 'teamMemberLinks' ? teamMemberLinks : table === 'migrationFlags' ? migrationFlags : teams
          return {
            collect: async () => matchIndex(rows, indexFn),
            unique: async () => matchIndex(rows, indexFn)[0] ?? null,
          }
        },
        collect: async () => [...teams],
      }),
      get: async (id: string) => find(teams, (team) => team._id === id) ?? null,
    },
  }
}

const ownerUser = { _id: 'owner_1' } as Doc<'users'>
const otherUser = { _id: 'other_1' } as Doc<'users'>
const ownedTask = { _id: 'task_write_1' as Id<'tasks'>, ownerId: 'owner_1', teamId: 'team_a' } as Doc<'tasks'>

describe('assertOwnerCanWriteTask', () => {
  it('allows the owner who is a List member and returns teamIds', async () => {
    const ctx = createTeamWriteGateCtx({
      teams: [{ _id: 'team_a', orgId: 'org_1', name: 'Team A' }],
      teamMemberLinks: [{ _id: 'link_1', userId: 'owner_1', teamId: 'team_a' }],
    })

    await expect(assertOwnerCanWriteTask(ctx as never, ownerUser, ownedTask)).resolves.toEqual({
      teamIds: ['team_a'],
    })
  })

  it('denies a non-owner even when they are a List member', async () => {
    const ctx = createTeamWriteGateCtx({
      teams: [{ _id: 'team_a', orgId: 'org_1', name: 'Team A' }],
      teamMemberLinks: [{ _id: 'link_1', userId: 'other_1', teamId: 'team_a' }],
    })

    await expect(assertOwnerCanWriteTask(ctx as never, otherUser, ownedTask)).rejects.toThrow('Access denied')
  })

  it('denies the owner who is not a member of the Task List', async () => {
    const ctx = createTeamWriteGateCtx({
      teams: [
        { _id: 'team_a', orgId: 'org_1', name: 'Team A' },
        { _id: 'team_other', orgId: 'org_1', name: 'Other' },
      ],
      teamMemberLinks: [{ _id: 'link_1', userId: 'owner_1', teamId: 'team_other' }],
    })

    await expect(assertOwnerCanWriteTask(ctx as never, ownerUser, ownedTask)).rejects.toThrow('Access denied')
  })

  it('denies the owner when the Task carries an empty List id', async () => {
    const ctx = createTeamWriteGateCtx({
      teams: [{ _id: 'team_a', orgId: 'org_1', name: 'Team A' }],
      teamMemberLinks: [{ _id: 'link_1', userId: 'owner_1', teamId: 'team_a' }],
    })
    const taskWithoutTeam = { ownerId: ownedTask.ownerId, teamId: '' }

    await expect(assertOwnerCanWriteTask(ctx as never, ownerUser, taskWithoutTeam)).rejects.toThrow('Access denied')
  })
})
