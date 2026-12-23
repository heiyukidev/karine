import { assign, every, filter, find, forEach, get, some } from 'lodash'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Doc, Id } from '../_generated/dataModel'
import * as productAnalytics from './productAnalytics'
import {
  archiveTeamForUser,
  createTeamForUser,
  deleteTeamForUser,
  renameTeamForUser,
  unarchiveTeamForUser,
} from './teamWrite'

const USER_ID = 'user-1'
const ORG_ID = 'org-1'
const NEW_TEAM_ID = 'team-new'

function orgDoc(overrides?: Partial<Doc<'orgs'>>): Doc<'orgs'> {
  return {
    _id: ORG_ID as Id<'orgs'>,
    _creationTime: 0,
    name: 'Acme',
    ownerIds: [USER_ID],
    isActive: true,
    ...overrides,
  }
}

function teamDoc(overrides?: Partial<Doc<'teams'>>): Doc<'teams'> {
  return {
    _id: 'team-1' as Id<'teams'>,
    _creationTime: 0,
    name: 'Inbox',
    orgId: ORG_ID,
    memberIds: [USER_ID],
    ownerIds: [USER_ID],
    isActive: true,
    isDeletable: true,
    ...overrides,
  }
}

function createCtx(options?: { org?: Doc<'orgs'> | null; teams?: Doc<'teams'>[]; insertedTeamId?: string }) {
  const org = options?.org === undefined ? orgDoc() : options.org
  const teams = [...(options?.teams ?? [])]
  const insertedTeamId = (options?.insertedTeamId ?? NEW_TEAM_ID) as Id<'teams'>
  const insertedDocs: Array<{ table: string; doc: Record<string, unknown> }> = []
  const docsById = new Map<string, Record<string, unknown>>()
  if (org) docsById.set(org._id as string, org as unknown as Record<string, unknown>)
  forEach(teams, (team) => {
    docsById.set(team._id as string, team as unknown as Record<string, unknown>)
  })

  const insert = vi.fn(async (table: string, doc: Record<string, unknown>) => {
    insertedDocs.push({ table, doc })
    if (table === 'teams') {
      docsById.set(insertedTeamId, assign({}, doc, { _id: insertedTeamId }))
      teams.push(assign({}, doc, { _id: insertedTeamId }) as Doc<'teams'>)
      return insertedTeamId
    }
    const id = `${table}-${insertedDocs.length}`
    docsById.set(id, assign({}, doc, { _id: id }))
    return id
  })

  const patch = vi.fn(async (id: string, patchDoc: Record<string, unknown>) => {
    const existing = docsById.get(id)
    if (existing) docsById.set(id, assign({}, existing, patchDoc))
    const team = find(teams, (row) => row._id === id)
    if (team) assign(team, patchDoc)
  })

  const ctx = {
    db: {
      normalizeId: (_table: string, id: string) => id,
      get: vi.fn(async (id: string) => docsById.get(id) ?? null),
      query: vi.fn((table: string) => ({
        withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
          const constraints: [string, unknown][] = []
          const q = {
            eq: (field: string, value: unknown) => {
              constraints.push([field, value])
              return q
            },
          }
          indexFn(q)
          const rows = table === 'teams' ? teams : []
          const matched = filter(rows, (row) => every(constraints, ([field, value]) => get(row, field) === value))
          return { collect: vi.fn(async () => matched) }
        },
      })),
      insert,
      patch,
      delete: vi.fn(async () => undefined),
    },
    scheduler: { runAfter: vi.fn() },
  }

  return { ctx, insert, insertedDocs, patch }
}

describe('createTeamForUser', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('inserts a team, member links, and team_created analytics', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const { ctx, insertedDocs } = createCtx({
      org: orgDoc({ ownerIds: ['owner-other'] }),
      teams: [teamDoc({ name: 'Inbox', isDeletable: false })],
    })

    const created = await createTeamForUser(ctx as never, {
      userId: USER_ID,
      orgId: ORG_ID,
      name: 'Groceries',
      pictureUrl: 'https://example.com/pic.png',
    })

    const teamDocInsert = find(insertedDocs, (row) => row.table === 'teams')?.doc
    expect(teamDocInsert).toEqual({
      name: 'Groceries',
      orgId: ORG_ID,
      memberIds: [USER_ID],
      ownerIds: [USER_ID],
      isActive: true,
      isDeletable: true,
      pictureUrl: 'https://example.com/pic.png',
    })
    expect(some(insertedDocs, (row) => row.table === 'teamMemberLinks' && row.doc.userId === USER_ID)).toBe(true)
    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: USER_ID,
      event: 'team_created',
      properties: { team_id: NEW_TEAM_ID, org_id: ORG_ID },
    })
    expect(created?._id).toBe(NEW_TEAM_ID)
  })

  it('throws Access denied when the user is not an org member', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const { ctx, insert } = createCtx({
      org: orgDoc({ ownerIds: ['owner-other'] }),
      teams: [teamDoc({ memberIds: ['someone-else'], ownerIds: ['someone-else'] })],
    })

    await expect(
      createTeamForUser(ctx as never, {
        userId: USER_ID,
        orgId: ORG_ID,
        name: 'Groceries',
      }),
    ).rejects.toThrow('Access denied')
    expect(insert).not.toHaveBeenCalled()
    expect(productAnalytics.scheduleDomainEvent).not.toHaveBeenCalled()
  })

  it('reuses an active List of the same name for an MCP create, and inserts none', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const groceries = teamDoc({ _id: 'team-groceries' as Id<'teams'>, name: 'Groceries' })
    const { ctx, insert } = createCtx({ teams: [teamDoc({ isDeletable: false }), groceries] })

    const created = await createTeamForUser(ctx as never, {
      userId: USER_ID,
      orgId: ORG_ID,
      name: '  groceries ',
      origin: 'mcp',
    })

    expect(created?._id).toBe('team-groceries')
    expect(insert).not.toHaveBeenCalled()
  })

  it('tags a new List made over MCP with origin mcp on team_created', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const { ctx } = createCtx({ teams: [teamDoc({ isDeletable: false })] })

    await createTeamForUser(ctx as never, { userId: USER_ID, orgId: ORG_ID, name: 'Trips', origin: 'mcp' })

    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: USER_ID,
      event: 'team_created',
      properties: { team_id: NEW_TEAM_ID, org_id: ORG_ID, origin: 'mcp' },
    })
  })
})

describe('createTeamForUser Create id', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns the existing List and does not rewrite it', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const { ctx, insert } = createCtx({
      org: orgDoc({ ownerIds: ['owner-other'] }),
      teams: [teamDoc({ name: 'Inbox', isDeletable: false })],
    })

    const first = await createTeamForUser(ctx as never, {
      userId: USER_ID,
      orgId: ORG_ID,
      name: 'Groceries',
      createId: 'create_list_1',
    })
    const second = await createTeamForUser(ctx as never, {
      userId: USER_ID,
      orgId: ORG_ID,
      name: 'Rewritten',
      createId: 'create_list_1',
    })

    expect(second?._id).toBe(first?._id)
    expect(second?.name).toBe('Groceries')
    expect(second?.createId).toBe('create_list_1')
    expect(insert).toHaveBeenCalledTimes(2) // teams + teamMemberLinks once
  })

  it('still inserts when no Create id is sent', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const { ctx } = createCtx({
      org: orgDoc({ ownerIds: ['owner-other'] }),
      teams: [teamDoc({ name: 'Inbox', isDeletable: false })],
    })

    const created = await createTeamForUser(ctx as never, {
      userId: USER_ID,
      orgId: ORG_ID,
      name: 'Groceries',
    })

    expect(created?.createId).toBeUndefined()
  })
})

describe('archiveTeamForUser', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('refuses to archive Inbox when isDeletable is false', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const inbox = teamDoc({ name: 'Inbox', isDeletable: false })
    const { ctx, patch } = createCtx({
      org: orgDoc({ ownerIds: ['owner-other'] }),
      teams: [inbox],
    })

    await expect(archiveTeamForUser(ctx as never, { userId: USER_ID, teamId: inbox._id })).rejects.toThrow(
      'Cannot archive the default team',
    )
    expect(patch).not.toHaveBeenCalled()
    expect(productAnalytics.scheduleDomainEvent).not.toHaveBeenCalled()
  })

  it('patches isActive false and clears the public link', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const team = teamDoc({
      _id: 'team-groceries' as Id<'teams'>,
      name: 'Groceries',
      isDeletable: true,
      isPublic: true,
      publicToken: 'tok_public',
    })
    const { ctx, patch } = createCtx({
      org: orgDoc({ ownerIds: ['owner-other'] }),
      teams: [team],
    })

    await archiveTeamForUser(ctx as never, { userId: USER_ID, teamId: team._id })

    expect(patch).toHaveBeenCalledWith(team._id, {
      isActive: false,
      isPublic: false,
      publicToken: undefined,
    })
    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: USER_ID,
      event: 'team_archived',
      properties: { team_id: team._id },
    })
  })
})

describe('unarchiveTeamForUser', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('patches isActive true for a team owner', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const team = teamDoc({
      _id: 'team-groceries' as Id<'teams'>,
      name: 'Groceries',
      isActive: false,
      isDeletable: true,
    })
    const { ctx, patch } = createCtx({
      org: orgDoc({ ownerIds: ['owner-other'] }),
      teams: [team],
    })

    await unarchiveTeamForUser(ctx as never, { userId: USER_ID, teamId: team._id })

    expect(patch).toHaveBeenCalledWith(team._id, { isActive: true })
    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: USER_ID,
      event: 'team_unarchived',
      properties: { team_id: team._id },
    })
  })
})

describe('deleteTeamForUser', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('refuses to delete Inbox when isDeletable is false', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const inbox = teamDoc({ name: 'Inbox', isDeletable: false })
    const { ctx } = createCtx({
      org: orgDoc(),
      teams: [inbox],
    })

    await expect(deleteTeamForUser(ctx as never, { userId: USER_ID, teamId: inbox._id })).rejects.toThrow(
      'Cannot delete the default team',
    )
    expect(ctx.db.delete).not.toHaveBeenCalled()
    expect(productAnalytics.scheduleDomainEvent).not.toHaveBeenCalled()
  })
})

describe('renameTeamForUser List kind', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lets the List owner mark a List as a Collection and back', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const list = teamDoc({ name: 'Movies' })
    const { ctx, patch } = createCtx({ teams: [list] })

    const marked = await renameTeamForUser(ctx as never, { userId: USER_ID, teamId: list._id, kind: 'collection' })
    expect(patch).toHaveBeenCalledWith(list._id, { kind: 'collection' })
    expect(marked?.kind).toBe('collection')

    const back = await renameTeamForUser(ctx as never, { userId: USER_ID, teamId: list._id, kind: 'tasks' })
    expect(patch).toHaveBeenLastCalledWith(list._id, { kind: 'tasks' })
    expect(back?.kind).toBe('tasks')
  })

  it('refuses a non-owner', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const list = teamDoc({ name: 'Movies', ownerIds: ['owner-other'] })
    const { ctx, patch } = createCtx({ teams: [list] })

    await expect(
      renameTeamForUser(ctx as never, { userId: USER_ID, teamId: list._id, kind: 'collection' }),
    ).rejects.toThrow('Access denied')
    expect(patch).not.toHaveBeenCalled()
  })

  it('refuses to make the Inbox a Collection', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const inbox = teamDoc({ name: 'Inbox', isDeletable: false })
    const { ctx, patch } = createCtx({ teams: [inbox] })

    await expect(
      renameTeamForUser(ctx as never, { userId: USER_ID, teamId: inbox._id, kind: 'collection' }),
    ).rejects.toThrow('The Inbox is always a tasks List')
    expect(patch).not.toHaveBeenCalled()
  })

  it('writes nothing when the Inbox is asked for the tasks kind it already has', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const inbox = teamDoc({ name: 'Inbox', isDeletable: false })
    const { ctx, patch } = createCtx({ teams: [inbox] })

    await renameTeamForUser(ctx as never, { userId: USER_ID, teamId: inbox._id, kind: 'tasks' })
    expect(patch).not.toHaveBeenCalled()
  })
})
