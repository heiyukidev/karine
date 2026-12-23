import { assign, every, filter, find, forEach, get } from 'lodash'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Doc, Id } from '../_generated/dataModel'
import * as auth from './auth'
import * as productAnalytics from './productAnalytics'
import { archiveTagForUser, createTagForUser, deleteTagForUser, updateTagForUser } from './tagWrite'

const USER_ID = 'user-1'
const TEAM_ID = 'team-1'
const NEW_TAG_ID = 'tag-new'

function tagDoc(overrides?: Partial<Doc<'tags'>>): Doc<'tags'> {
  return {
    _id: 'tag-1' as Id<'tags'>,
    _creationTime: 0,
    title: 'Work',
    color: '#808080',
    status: 'active',
    ownerId: USER_ID,
    teamId: TEAM_ID,
    ...overrides,
  }
}

function createCtx(options?: { tags?: Doc<'tags'>[]; insertedTagId?: string }) {
  const tags = [...(options?.tags ?? [])]
  const insertedTagId = (options?.insertedTagId ?? NEW_TAG_ID) as Id<'tags'>
  const insertedDocs: Array<{ table: string; doc: Record<string, unknown> }> = []
  const docsById = new Map<string, Record<string, unknown>>()
  forEach(tags, (tag) => {
    docsById.set(tag._id as string, tag as unknown as Record<string, unknown>)
  })

  const insert = vi.fn(async (table: string, doc: Record<string, unknown>) => {
    insertedDocs.push({ table, doc })
    if (table === 'tags') {
      docsById.set(insertedTagId, assign({}, doc, { _id: insertedTagId }))
      tags.push(assign({}, doc, { _id: insertedTagId }) as Doc<'tags'>)
      return insertedTagId
    }
    const id = `${table}-${insertedDocs.length}`
    docsById.set(id, assign({}, doc, { _id: id }))
    return id
  })

  const patch = vi.fn(async (id: string, patchDoc: Record<string, unknown>) => {
    const existing = docsById.get(id)
    if (existing) docsById.set(id, assign({}, existing, patchDoc))
    const tag = find(tags, (row) => row._id === id)
    if (tag) assign(tag, patchDoc)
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
          const rows = table === 'tags' ? tags : []
          const matched = filter(rows, (row) => every(constraints, ([field, value]) => get(row, field) === value))
          return {
            collect: vi.fn(async () => matched),
            first: vi.fn(async () => matched[0] ?? null),
          }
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

describe('createTagForUser Clerk origin', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('inserts an active tag and tag_created analytics', async () => {
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue([TEAM_ID])
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const { ctx, insertedDocs } = createCtx()

    const created = await createTagForUser(ctx as never, {
      userId: USER_ID,
      teamId: TEAM_ID,
      title: 'Errands',
      origin: 'clerk',
    })

    expect(find(insertedDocs, (row) => row.table === 'tags')?.doc).toEqual({
      title: 'Errands',
      color: '#808080',
      status: 'active',
      ownerId: USER_ID,
      teamId: TEAM_ID,
    })
    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: USER_ID,
      event: 'tag_created',
      properties: { tag_id: NEW_TAG_ID, team_id: TEAM_ID },
    })
    expect(get(created, '_id')).toBe(NEW_TAG_ID)
  })

  it('throws Access denied when the team is not in getUserTeamIds', async () => {
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-other'])
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const { ctx, insert } = createCtx()

    await expect(
      createTagForUser(ctx as never, {
        userId: USER_ID,
        teamId: TEAM_ID,
        title: 'Errands',
        origin: 'clerk',
      }),
    ).rejects.toThrow('Access denied')
    expect(insert).not.toHaveBeenCalled()
    expect(productAnalytics.scheduleDomainEvent).not.toHaveBeenCalled()
  })
})

describe('createTagForUser Internal origin', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('inserts with caller status and tag_upserted_internal', async () => {
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue([])
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const { ctx, insertedDocs } = createCtx()

    const created = await createTagForUser(ctx as never, {
      userId: USER_ID,
      teamId: TEAM_ID,
      title: 'Focus',
      color: '#808080',
      status: 'active',
      origin: 'internal',
    })

    expect(auth.getUserTeamIds).not.toHaveBeenCalled()
    expect(find(insertedDocs, (row) => row.table === 'tags')?.doc).toEqual({
      title: 'Focus',
      color: '#808080',
      status: 'active',
      ownerId: USER_ID,
      teamId: TEAM_ID,
    })
    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: USER_ID,
      event: 'tag_upserted_internal',
      properties: { tag_id: NEW_TAG_ID, team_id: TEAM_ID },
    })
    expect(get(created, '_id')).toBe(NEW_TAG_ID)
  })
})

describe('createTagForUser Create id', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns the existing Tag and does not rewrite it', async () => {
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue([TEAM_ID])
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const { ctx, insert } = createCtx()

    const first = await createTagForUser(ctx as never, {
      userId: USER_ID,
      teamId: TEAM_ID,
      title: 'Errands',
      createId: 'create_tag_1',
      origin: 'clerk',
    })
    const second = await createTagForUser(ctx as never, {
      userId: USER_ID,
      teamId: TEAM_ID,
      title: 'Rewritten',
      createId: 'create_tag_1',
      origin: 'clerk',
    })

    expect(second?._id).toBe(first?._id)
    expect(second?.title).toBe('Errands')
    expect(second?.createId).toBe('create_tag_1')
    expect(insert).toHaveBeenCalledTimes(1)
  })

  it('returns an existing usable Tag with the same title', async () => {
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue([TEAM_ID])
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const existing = tagDoc({ _id: 'tag_work' as Id<'tags'>, title: 'Work' })
    const { ctx, insert } = createCtx({ tags: [existing] })

    const created = await createTagForUser(ctx as never, {
      userId: USER_ID,
      teamId: TEAM_ID,
      title: '  work  ',
      createId: 'create_tag_new',
      origin: 'clerk',
    })

    expect(created?._id).toBe('tag_work')
    expect(insert).not.toHaveBeenCalled()
  })

  it('inserts a new Tag when only an archived Tag shares the title', async () => {
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue([TEAM_ID])
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const archived = tagDoc({ _id: 'tag_archived' as Id<'tags'>, title: 'Work', status: 'archived' })
    const { ctx, insert } = createCtx({ tags: [archived] })

    const created = await createTagForUser(ctx as never, {
      userId: USER_ID,
      teamId: TEAM_ID,
      title: 'Work',
      createId: 'create_tag_active',
      origin: 'clerk',
    })

    expect(created?._id).toBe(NEW_TAG_ID)
    expect(insert).toHaveBeenCalledTimes(1)
  })
})

describe('updateTagForUser', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('refuses a non-owner even when the user is on the team', async () => {
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue([TEAM_ID])
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const tag = tagDoc({ ownerId: 'owner-other' })
    const { ctx, patch } = createCtx({ tags: [tag] })

    await expect(updateTagForUser(ctx as never, { userId: USER_ID, tagId: tag._id, title: 'Renamed' })).rejects.toThrow(
      'Access denied',
    )
    expect(patch).not.toHaveBeenCalled()
    expect(productAnalytics.scheduleDomainEvent).not.toHaveBeenCalled()
  })
})

describe('archiveTagForUser and deleteTagForUser', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('archives by setting status archived', async () => {
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue([TEAM_ID])
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const tag = tagDoc()
    const { ctx, patch } = createCtx({ tags: [tag] })

    await archiveTagForUser(ctx as never, { userId: USER_ID, tagId: tag._id })

    expect(patch).toHaveBeenCalledWith(tag._id, { status: 'archived' })
    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: USER_ID,
      event: 'tag_archived',
      properties: { tag_id: tag._id, team_id: TEAM_ID },
    })
  })

  it('deletes by setting status deleted', async () => {
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue([TEAM_ID])
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined)
    const tag = tagDoc()
    const { ctx, patch } = createCtx({ tags: [tag] })

    const deleted = await deleteTagForUser(ctx as never, { userId: USER_ID, tagId: tag._id })

    expect(patch).toHaveBeenCalledWith(tag._id, { status: 'deleted' })
    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: USER_ID,
      event: 'tag_deleted',
      properties: { tag_id: tag._id, team_id: TEAM_ID },
    })
    expect(get(deleted, 'status')).toBe('deleted')
  })
})
