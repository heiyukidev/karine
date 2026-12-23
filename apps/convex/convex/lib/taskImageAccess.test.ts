import { describe, expect, it, vi, afterEach } from 'vitest'
import { filter, find } from 'lodash'
import { ConvexError } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import * as auth from './auth'
import * as taskAttachmentStorage from './taskAttachmentStorage'
import {
  assertUserCanRegisterTaskImageUpload,
  assertUserCanSetTaskImageStorageId,
  assertTaskImageExportAllowed,
  ensureTaskImageUploadForTaskIfAllowed,
  ensureTaskImageUploadRecord,
  resolveTaskImageUrlIfAllowed,
  userCanAccessTaskImageStorage,
  userHasRegisteredTaskImageUpload,
} from './taskImageAccess'

const storageId = 'storage-1' as Id<'_storage'>
const taskId = 'task-1' as Id<'tasks'>

const makeCtx = (
  upload: { userId: string; storageId: Id<'_storage'> } | null,
  task?: {
    imageStorageId?: Id<'_storage'>
    teamId: string
    ownerId?: string
  },
  referencingTasks: Array<{ ownerId: string; imageStorageId?: Id<'_storage'> }> = [],
  options?: {
    getUrl?: string | null
    insert?: ReturnType<typeof vi.fn>
    referencingAttachments?: Array<{ taskId: Id<'tasks'>; storageId: Id<'_storage'> }>
  },
) => ({
  db: {
    normalizeId: (_table: string, id: string) => id,
    query: vi.fn((table: string) => {
      if (table === 'taskImageUploads') {
        return {
          withIndex: vi.fn(() => ({
            first: vi.fn(async () => upload),
          })),
        }
      }
      if (table === 'taskMemberships') {
        return {
          withIndex: vi.fn(() => ({
            first: vi.fn(async () => null),
          })),
        }
      }
      if (table === 'taskAttachments') {
        return {
          withIndex: vi.fn((_index: string, fn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
            const eqCalls: Record<string, unknown> = {}
            const q = {
              eq: (field: string, value: unknown) => {
                eqCalls[field] = value
                return q
              },
            }
            fn(q)
            const rows = options?.referencingAttachments ?? []
            if (eqCalls.storageId === storageId) {
              return {
                first: vi.fn(async () => find(rows, (row) => row.storageId === storageId) ?? null),
                collect: vi.fn(async () => filter(rows, (row) => row.storageId === storageId)),
              }
            }
            if (eqCalls.taskId === taskId) {
              return {
                first: vi.fn(async () => find(rows, (row) => row.taskId === taskId) ?? null),
                collect: vi.fn(async () => filter(rows, (row) => row.taskId === taskId)),
              }
            }
            return {
              first: vi.fn(async () => null),
              collect: vi.fn(async () => []),
            }
          }),
        }
      }
      return {
        filter: vi.fn(() => ({
          collect: vi.fn(async () => referencingTasks),
          first: vi.fn(async () => referencingTasks[0] ?? null),
        })),
        withIndex: vi.fn(() => ({
          first: vi.fn(async () => upload),
          collect: vi.fn(async () => referencingTasks),
        })),
      }
    }),
    get: vi.fn(async (id: Id<'tasks'>) => (id === taskId ? (task ?? null) : null)),
    insert: options?.insert ?? vi.fn(async () => 'upload-1' as Id<'taskImageUploads'>),
  },
  storage: {
    getUrl: vi.fn(async () => (options && 'getUrl' in options ? options.getUrl : 'https://example.com/image')),
  },
})

const baseTask = (overrides: Partial<Doc<'tasks'>> = {}): Doc<'tasks'> =>
  ({
    _id: taskId,
    _creationTime: 1_700_000_000_000,
    title: 'Task',
    status: 'active',
    ownerId: 'user-1',
    teamId: 'team-1',
    imageStorageId: storageId,
    ...overrides,
  }) as Doc<'tasks'>

describe('taskImageAccess', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('grants access when user registered the upload', async () => {
    const ctx = makeCtx({ userId: 'user-1', storageId })
    expect(await userHasRegisteredTaskImageUpload(ctx as never, 'user-1', storageId)).toBe(true)
    expect(await userCanAccessTaskImageStorage(ctx as never, 'user-1', storageId, ['team-1'])).toBe(true)
  })

  it('denies access when another user registered the upload and no task context', async () => {
    const ctx = makeCtx({ userId: 'user-2', storageId })
    expect(await userCanAccessTaskImageStorage(ctx as never, 'user-1', storageId, ['team-1'])).toBe(false)
  })

  it('allows team member to view image on a task with registered upload', async () => {
    const ctx = makeCtx({ userId: 'user-2', storageId }, { imageStorageId: storageId, teamId: 'team-1' })
    expect(await userCanAccessTaskImageStorage(ctx as never, 'user-1', storageId, ['team-1'], String(taskId))).toBe(
      true,
    )
  })

  it('rejects setting imageStorageId without upload registration', async () => {
    const ctx = makeCtx(null)
    await expect(assertUserCanSetTaskImageStorageId(ctx as never, 'user-1', storageId)).rejects.toThrow(ConvexError)
  })

  it('allows unchanged imageStorageId on the same task', async () => {
    const ctx = makeCtx(null)
    await expect(
      assertUserCanSetTaskImageStorageId(ctx as never, 'user-1', storageId, storageId),
    ).resolves.toBeUndefined()
  })

  it('allows setting imageStorageId when user registered the upload', async () => {
    const ctx = makeCtx({ userId: 'user-1', storageId })
    await expect(assertUserCanSetTaskImageStorageId(ctx as never, 'user-1', storageId)).resolves.toBeUndefined()
  })

  it('allows registering an upload with no existing registration or referencing task', async () => {
    const ctx = makeCtx(null)
    await expect(assertUserCanRegisterTaskImageUpload(ctx as never, 'user-1', storageId)).resolves.toBeUndefined()
  })

  it('denies registering when another user already registered the upload', async () => {
    const ctx = makeCtx({ userId: 'user-2', storageId })
    await expect(assertUserCanRegisterTaskImageUpload(ctx as never, 'user-1', storageId)).rejects.toThrow(ConvexError)
  })

  it('allows registering when caller owns the task referencing the storageId', async () => {
    const ctx = makeCtx(null, undefined, [{ ownerId: 'user-1', imageStorageId: storageId }])
    await expect(assertUserCanRegisterTaskImageUpload(ctx as never, 'user-1', storageId)).resolves.toBeUndefined()
  })

  it('denies registering when another user task references the storageId', async () => {
    const ctx = makeCtx(null, undefined, [{ ownerId: 'user-2', imageStorageId: storageId }])
    await expect(assertUserCanRegisterTaskImageUpload(ctx as never, 'user-1', storageId)).rejects.toThrow(ConvexError)
  })

  describe('ensureTaskImageUploadForTaskIfAllowed', () => {
    it('denies when user is not on task team', async () => {
      vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-other'])
      const insert = vi.fn()
      const ctx = makeCtx(null, { imageStorageId: storageId, teamId: 'team-1', ownerId: 'user-1' }, [], { insert })
      const allowed = await ensureTaskImageUploadForTaskIfAllowed(ctx as never, 'user-1', String(taskId))
      expect(allowed).toBe(false)
      expect(insert).not.toHaveBeenCalled()
    })

    it('ensures upload row when user has team access', async () => {
      vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
      const insert = vi.fn(async () => 'upload-1' as Id<'taskImageUploads'>)
      const ctx = makeCtx(null, { imageStorageId: storageId, teamId: 'team-1', ownerId: 'user-1' }, [], { insert })
      const allowed = await ensureTaskImageUploadForTaskIfAllowed(ctx as never, 'user-1', String(taskId))
      expect(allowed).toBe(true)
      expect(insert).toHaveBeenCalled()
    })
  })

  describe('ensureTaskImageUploadRecord', () => {
    it('inserts upload row for legacy task image', async () => {
      const insert = vi.fn(async () => 'upload-1' as Id<'taskImageUploads'>)
      const ctx = makeCtx(null, undefined, [], { insert })
      const inserted = await ensureTaskImageUploadRecord(ctx as never, baseTask())
      expect(inserted).toBe(true)
      expect(insert).toHaveBeenCalledWith('taskImageUploads', {
        userId: 'user-1',
        storageId,
        createdAt: 1_700_000_000_000,
      })
    })

    it('skips when upload row already exists', async () => {
      const insert = vi.fn()
      const ctx = makeCtx({ userId: 'user-1', storageId }, undefined, [], { insert })
      const inserted = await ensureTaskImageUploadRecord(ctx as never, baseTask())
      expect(inserted).toBe(false)
      expect(insert).not.toHaveBeenCalled()
    })

    it('skips when task has no imageStorageId', async () => {
      const insert = vi.fn()
      const ctx = makeCtx(null, undefined, [], { insert })
      const inserted = await ensureTaskImageUploadRecord(ctx as never, baseTask({ imageStorageId: undefined }))
      expect(inserted).toBe(false)
      expect(insert).not.toHaveBeenCalled()
    })
  })

  describe('assertTaskImageExportAllowed', () => {
    it('allows export when task image matches storage and user has access', async () => {
      const ctx = makeCtx({ userId: 'user-1', storageId }, { imageStorageId: storageId, teamId: 'team-1' })
      await expect(
        assertTaskImageExportAllowed(ctx as never, 'user-1', storageId, ['team-1'], String(taskId)),
      ).resolves.toBeUndefined()
    })

    it('denies export when storage is not linked on the task', async () => {
      vi.spyOn(taskAttachmentStorage, 'taskHasAttachmentStorage').mockResolvedValue(false)
      const ctx = makeCtx(
        { userId: 'user-1', storageId },
        { imageStorageId: 'other-storage' as Id<'_storage'>, teamId: 'team-1' },
      )
      await expect(
        assertTaskImageExportAllowed(ctx as never, 'user-1', storageId, ['team-1'], String(taskId)),
      ).rejects.toThrow(ConvexError)
    })

    it('denies export when user is not on task team', async () => {
      const ctx = makeCtx({ userId: 'user-1', storageId }, { imageStorageId: storageId, teamId: 'team-1' })
      await expect(
        assertTaskImageExportAllowed(ctx as never, 'user-1', storageId, ['team-other'], String(taskId)),
      ).rejects.toThrow(ConvexError)
    })

    it('denies export when task is missing', async () => {
      const ctx = makeCtx({ userId: 'user-1', storageId })
      await expect(
        assertTaskImageExportAllowed(ctx as never, 'user-1', storageId, ['team-1'], String(taskId)),
      ).rejects.toThrow(ConvexError)
    })
  })

  describe('resolveTaskImageUrlIfAllowed', () => {
    it('returns no_upload_row when upload registration is missing', async () => {
      const ctx = makeCtx(null, { imageStorageId: storageId, teamId: 'team-1' })
      await expect(
        resolveTaskImageUrlIfAllowed(ctx as never, 'user-1', storageId, ['team-1'], String(taskId)),
      ).resolves.toEqual({ url: null, reason: 'no_upload_row' })
    })

    it('returns storage_url_failed when signed URL is unavailable', async () => {
      const ctx = makeCtx({ userId: 'user-1', storageId }, { imageStorageId: storageId, teamId: 'team-1' }, [], {
        getUrl: null,
      })
      await expect(
        resolveTaskImageUrlIfAllowed(ctx as never, 'user-1', storageId, ['team-1'], String(taskId)),
      ).resolves.toEqual({ url: null, reason: 'storage_url_failed' })
    })

    it('returns url for team member via registered upload owner', async () => {
      const ctx = makeCtx({ userId: 'user-2', storageId }, { imageStorageId: storageId, teamId: 'team-1' })
      await expect(
        resolveTaskImageUrlIfAllowed(ctx as never, 'user-1', storageId, ['team-1'], String(taskId)),
      ).resolves.toEqual({ url: 'https://example.com/image' })
    })
  })
})
