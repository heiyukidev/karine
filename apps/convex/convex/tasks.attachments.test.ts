import { describe, expect, it, vi, afterEach } from 'vitest'
import { ConvexError } from 'convex/values'
import { map, range } from 'lodash'
import type { Doc, Id } from './_generated/dataModel'
import * as auth from './lib/auth'
import * as productAnalytics from './lib/productAnalytics'
import * as taskAttachments from './lib/taskAttachments'
import { addAttachmentsForUser, registerUploadForUser } from './lib/taskAttachmentWrite'
import * as taskImageAccess from './lib/taskImageAccess'
import { createForCurrentUserHandler } from './tasks'

const storageId = 'storage-1' as Id<'_storage'>
const taskId = 'task-1' as Id<'tasks'>
const user = { _id: 'user-1' } as Doc<'users'>

const baseTask = (): Doc<'tasks'> =>
  ({
    _id: taskId,
    _creationTime: Date.now(),
    title: 'Task',
    status: 'active',
    priority: 'Neutral',
    ownerId: 'user-1',
    teamId: 'team-1',
  }) as Doc<'tasks'>

const fileAttachment = (index: number): Doc<'taskAttachments'> =>
  ({
    _id: `att-${index}` as Id<'taskAttachments'>,
    taskId,
    storageId: `storage-${index}` as Id<'_storage'>,
    kind: 'file' as const,
    contentType: 'application/pdf',
    fileName: 'file.pdf',
    sizeBytes: 100,
    sortOrder: index,
    createdAt: 1,
    _creationTime: 1,
  }) as Doc<'taskAttachments'>

describe('task attachment write', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('addAttachmentsForUser counts orphan legacy imageStorageId toward cap', async () => {
    const legacyImageStorageId = 'legacy-image' as Id<'_storage'>
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(taskAttachments, 'listAttachmentsForTask').mockResolvedValue(
      map(range(taskAttachments.MAX_TASK_ATTACHMENTS - 1), (index) => fileAttachment(index)),
    )
    const insertRows = vi.spyOn(taskAttachments, 'insertAttachmentRowsForTask').mockResolvedValue([])

    await expect(
      addAttachmentsForUser(
        {
          db: {
            normalizeId: (_table: string, id: string) => id,
            get: vi.fn(async () => ({ ...baseTask(), imageStorageId: legacyImageStorageId })),
          },
        } as never,
        user,
        { taskId: String(taskId), storageIds: ['storage-new' as Id<'_storage'>] },
      ),
    ).rejects.toThrow(ConvexError)

    expect(insertRows).not.toHaveBeenCalled()
  })

  it('addAttachmentsForUser rejects when cap would be exceeded', async () => {
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(taskAttachments, 'listAttachmentsForTask').mockResolvedValue(
      map(range(taskAttachments.MAX_TASK_ATTACHMENTS), (index) => fileAttachment(index)),
    )
    const insertRows = vi.spyOn(taskAttachments, 'insertAttachmentRowsForTask').mockResolvedValue([])

    await expect(
      addAttachmentsForUser(
        {
          db: {
            normalizeId: (_table: string, id: string) => id,
            get: vi.fn(async () => baseTask()),
          },
        } as never,
        user,
        { taskId: String(taskId), storageIds: ['storage-new' as Id<'_storage'>] },
      ),
    ).rejects.toThrow(ConvexError)

    expect(insertRows).not.toHaveBeenCalled()
  })

  it('addAttachmentsForUser ignores duplicate storage ids', async () => {
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(taskAttachments, 'listAttachmentsForTask').mockResolvedValue([])
    vi.spyOn(taskAttachments, 'assertUserCanAttachStorageIds').mockResolvedValue(undefined)
    vi.spyOn(taskAttachments, 'syncTaskImageStorageIdMirror').mockResolvedValue(undefined)
    const insertRows = vi.spyOn(taskAttachments, 'insertAttachmentRowsForTask').mockResolvedValue([])

    await addAttachmentsForUser(
      {
        db: {
          normalizeId: (_table: string, id: string) => id,
          get: vi.fn(async () => baseTask()),
        },
      } as never,
      user,
      { taskId: String(taskId), storageIds: [storageId, storageId] },
    )

    expect(insertRows).toHaveBeenCalledWith(expect.anything(), taskId, [{ storageId }], 0)
  })

  it('createForCurrentUserHandler dual-writes attachment rows and imageStorageId mirror', async () => {
    const imageStorageId = 'image-1' as Id<'_storage'>
    const fileStorageId = 'file-1' as Id<'_storage'>
    const insertedTaskId = 'task-new' as Id<'tasks'>

    vi.spyOn(auth, 'resolveUser').mockResolvedValue({ _id: 'user-1' } as never)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(taskAttachments, 'assertUserCanAttachStorageIds').mockResolvedValue(undefined)
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined)
    const insertRows = vi.spyOn(taskAttachments, 'insertAttachmentRowsForTask').mockResolvedValue([])
    const syncMirror = vi.spyOn(taskAttachments, 'syncTaskImageStorageIdMirror').mockResolvedValue(imageStorageId)

    const insert = vi.fn(async (table: string) => {
      if (table === 'tasks') return insertedTaskId
      return 'other'
    })
    const get = vi.fn(async (id: Id<'tasks'>) =>
      id === insertedTaskId
        ? ({
            ...baseTask(),
            _id: insertedTaskId,
            imageStorageId,
          } as Doc<'tasks'>)
        : null,
    )

    const ctx = {
      auth: {},
      db: {
        normalizeId: (_table: string, id: string) => id,
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => []),
          })),
        })),
        insert,
        get,
        patch: vi.fn(async () => undefined),
      },
      scheduler: { runAfter: vi.fn() },
    }

    await createForCurrentUserHandler(ctx as never, {
      title: 'Capture task',
      teamId: 'team-1',
      attachmentStorageIds: [fileStorageId, imageStorageId],
    })

    expect(insertRows).toHaveBeenCalledWith(
      expect.anything(),
      insertedTaskId,
      [{ storageId: fileStorageId }, { storageId: imageStorageId }],
      0,
    )
    expect(syncMirror).toHaveBeenCalledWith(expect.anything(), insertedTaskId)
  })

  it('createForCurrentUserHandler merges imageStorageId into attachmentStorageIds when both are sent', async () => {
    const imageStorageId = 'image-1' as Id<'_storage'>
    const fileStorageId = 'file-1' as Id<'_storage'>
    const insertedTaskId = 'task-new' as Id<'tasks'>

    vi.spyOn(auth, 'resolveUser').mockResolvedValue({ _id: 'user-1' } as never)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(taskAttachments, 'assertUserCanAttachStorageIds').mockResolvedValue(undefined)
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined)
    const insertRows = vi.spyOn(taskAttachments, 'insertAttachmentRowsForTask').mockResolvedValue([])
    vi.spyOn(taskAttachments, 'syncTaskImageStorageIdMirror').mockResolvedValue(imageStorageId)

    const ctx = {
      auth: {},
      db: {
        normalizeId: (_table: string, id: string) => id,
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => []),
          })),
        })),
        insert: vi.fn(async (table: string) => (table === 'tasks' ? insertedTaskId : 'other')),
        get: vi.fn(async (id: Id<'tasks'>) =>
          id === insertedTaskId ? ({ ...baseTask(), _id: insertedTaskId, imageStorageId } as Doc<'tasks'>) : null,
        ),
        patch: vi.fn(async () => undefined),
      },
      scheduler: { runAfter: vi.fn() },
    }

    await createForCurrentUserHandler(ctx as never, {
      title: 'Capture task',
      teamId: 'team-1',
      attachmentStorageIds: [fileStorageId],
      imageStorageId,
    })

    expect(insertRows).toHaveBeenCalledWith(
      expect.anything(),
      insertedTaskId,
      [{ storageId: fileStorageId }, { storageId: imageStorageId }],
      0,
    )
  })

  it('createForCurrentUserHandler legacy imageStorageId path still mirrors a primary attachment row', async () => {
    const insertedTaskId = 'task-new' as Id<'tasks'>

    vi.spyOn(auth, 'resolveUser').mockResolvedValue({ _id: 'user-1' } as never)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(taskImageAccess, 'assertUserCanSetTaskImageStorageId').mockResolvedValue(undefined)
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined)
    const syncPrimary = vi.spyOn(taskAttachments, 'syncPrimaryImageAttachmentMirror').mockResolvedValue(undefined)
    const insertRows = vi.spyOn(taskAttachments, 'insertAttachmentRowsForTask')

    const insert = vi.fn(async (table: string) => {
      if (table === 'tasks') return insertedTaskId
      return 'other'
    })

    const ctx = {
      auth: {},
      db: {
        normalizeId: (_table: string, id: string) => id,
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => []),
          })),
        })),
        insert,
        get: vi.fn(async (id: Id<'tasks'>) =>
          id === insertedTaskId
            ? ({ ...baseTask(), _id: insertedTaskId, imageStorageId: storageId } as Doc<'tasks'>)
            : null,
        ),
        patch: vi.fn(async () => undefined),
      },
      scheduler: { runAfter: vi.fn() },
    }

    await createForCurrentUserHandler(ctx as never, {
      title: 'Legacy image task',
      teamId: 'team-1',
      imageStorageId: storageId,
    })

    expect(insertRows).not.toHaveBeenCalled()
    expect(syncPrimary).toHaveBeenCalledWith(expect.anything(), insertedTaskId, storageId)
  })

  it('createForCurrentUserHandler persists Untitled when tag derivation leaves an empty title', async () => {
    const insertedTaskId = 'task-untitled' as Id<'tasks'>

    vi.spyOn(auth, 'resolveUser').mockResolvedValue({ _id: 'user-1' } as never)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined)

    const insert = vi.fn(async (table: string, doc: Record<string, unknown>) => {
      if (table === 'tasks') {
        expect(doc.title).toBe('Untitled')
        return insertedTaskId
      }
      return 'other'
    })

    const ctx = {
      auth: {},
      db: {
        normalizeId: (_table: string, id: string) => id,
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => [{ _id: 'tag-work', title: 'Work', status: 'active', teamId: 'team-1' }]),
          })),
        })),
        insert,
        get: vi.fn(async () => null),
        patch: vi.fn(async () => undefined),
      },
      scheduler: { runAfter: vi.fn() },
    }

    await createForCurrentUserHandler(ctx as never, {
      title: '#Work',
      teamId: 'team-1',
    })

    expect(insert).toHaveBeenCalled()
  })

  it('createForCurrentUserHandler merges explicit tagIds with title-derived tags', async () => {
    const insertedTaskId = 'task-merged-tags' as Id<'tasks'>

    vi.spyOn(auth, 'resolveUser').mockResolvedValue({ _id: 'user-1' } as never)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined)

    const insert = vi.fn(async (table: string, doc: Record<string, unknown>) => {
      if (table === 'tasks') {
        expect(doc.tagIds).toEqual(['tag-view', 'tag-work'])
        return insertedTaskId
      }
      return 'other'
    })

    const ctx = {
      auth: {},
      db: {
        normalizeId: (_table: string, id: string) => id,
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => [{ _id: 'tag-work', title: 'Work', status: 'active', teamId: 'team-1' }]),
          })),
        })),
        insert,
        get: vi.fn(async () => null),
        patch: vi.fn(async () => undefined),
      },
      scheduler: { runAfter: vi.fn() },
    }

    await createForCurrentUserHandler(ctx as never, {
      title: '#Work task',
      teamId: 'team-1',
      tagIds: ['tag-view'],
    })

    expect(insert).toHaveBeenCalled()
  })

  it('createForCurrentUserHandler persists explicit tagIds when title has no hash tags', async () => {
    const insertedTaskId = 'task-view-tag' as Id<'tasks'>

    vi.spyOn(auth, 'resolveUser').mockResolvedValue({ _id: 'user-1' } as never)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined)

    const insert = vi.fn(async (table: string, doc: Record<string, unknown>) => {
      if (table === 'tasks') {
        expect(doc.tagIds).toEqual(['tag-view'])
        return insertedTaskId
      }
      return 'other'
    })

    const ctx = {
      auth: {},
      db: {
        normalizeId: (_table: string, id: string) => id,
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => []),
          })),
        })),
        insert,
        get: vi.fn(async () => null),
        patch: vi.fn(async () => undefined),
      },
      scheduler: { runAfter: vi.fn() },
    }

    await createForCurrentUserHandler(ctx as never, {
      title: 'Plain task',
      teamId: 'team-1',
      tagIds: ['tag-view'],
    })

    expect(insert).toHaveBeenCalled()
  })

  it('registerUploadForUser persists provenance on upload row', async () => {
    vi.spyOn(taskAttachments, 'resolveAttachmentFields').mockResolvedValue({
      storageId,
      kind: 'file',
      contentType: 'text/markdown',
      fileName: 'notes.md',
      sizeBytes: 512,
    })
    vi.spyOn(taskImageAccess, 'assertUserCanRegisterTaskImageUpload').mockResolvedValue(undefined)

    const insert = vi.fn(async () => 'upload-1' as Id<'taskImageUploads'>)
    const ctx = {
      db: {
        normalizeId: (_table: string, id: string) => id,
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            first: vi.fn(async () => null),
          })),
        })),
        insert,
      },
    }

    await registerUploadForUser(ctx as never, user, {
      storageId,
      contentType: 'application/octet-stream',
      fileName: 'notes.md',
      sizeBytes: 512,
    })

    expect(insert).toHaveBeenCalledWith(
      'taskImageUploads',
      expect.objectContaining({
        contentType: 'text/markdown',
        fileName: 'notes.md',
        sizeBytes: 512,
      }),
    )
  })
})
