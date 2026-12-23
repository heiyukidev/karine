import { describe, expect, it, vi, afterEach } from 'vitest'
import { ConvexError } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import {
  MAX_ATTACHMENT_BYTES,
  MAX_TASK_ATTACHMENTS,
  assertAllowedAttachmentContentType,
  assertAttachmentCountWithinCap,
  assertAttachmentSizeWithinCap,
  copyAttachmentsToTask,
  dedupeStorageIds,
  deleteAllAttachmentsForTask,
  effectiveAttachmentCount,
  firstImageStorageIdBySortOrder,
  inferAttachmentKind,
  insertTaskCopyingAttachments,
  nextAttachmentSortOrder,
  prepareStorageIdsForAttach,
  resolveAttachmentFields,
  syncPrimaryImageAttachmentMirror,
} from './taskAttachments'

const storageId = 'storage-1' as Id<'_storage'>
const storageId2 = 'storage-2' as Id<'_storage'>
const taskId = 'task-1' as Id<'tasks'>

const makeAttachment = (overrides: Partial<Doc<'taskAttachments'>> = {}): Doc<'taskAttachments'> =>
  ({
    _id: 'att-1' as Id<'taskAttachments'>,
    _creationTime: 1,
    taskId,
    storageId,
    kind: 'image',
    contentType: 'image/jpeg',
    fileName: 'photo.jpg',
    sizeBytes: 1024,
    sortOrder: 0,
    createdAt: 1,
    ...overrides,
  }) as Doc<'taskAttachments'>

const makeResolveCtx = (
  storageMeta: { contentType?: string; size: number } | null,
  uploadRow?: { contentType?: string; fileName?: string } | null,
) => ({
  db: {
    system: {
      get: vi.fn(async () => storageMeta),
    },
    query: vi.fn((table: string) => {
      if (table === 'taskImageUploads') {
        return {
          withIndex: vi.fn(() => ({
            first: vi.fn(async () => uploadRow ?? null),
          })),
        }
      }
      return {
        withIndex: vi.fn(() => ({
          collect: vi.fn(async () => []),
          first: vi.fn(async () => null),
        })),
      }
    }),
  },
})

describe('taskAttachments helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('infers image and file kinds from allowed content types', () => {
    expect(inferAttachmentKind('image/jpeg')).toBe('image')
    expect(inferAttachmentKind('application/pdf')).toBe('file')
    expect(inferAttachmentKind('text/markdown')).toBe('file')
    expect(inferAttachmentKind('text/csv')).toBe('file')
    expect(inferAttachmentKind('application/json')).toBe('file')
    expect(inferAttachmentKind('application/zip')).toBeNull()
  })

  it('rejects disallowed content types', () => {
    expect(() => assertAllowedAttachmentContentType('application/zip')).toThrow(ConvexError)
  })

  it('rejects files over 10 MiB', () => {
    expect(() => assertAttachmentSizeWithinCap(MAX_ATTACHMENT_BYTES + 1)).toThrow(ConvexError)
  })

  it('rejects attachment counts above the cap', () => {
    expect(() => assertAttachmentCountWithinCap(MAX_TASK_ATTACHMENTS, 1)).toThrow(ConvexError)
  })

  it('dedupes incoming storage ids and skips ids already on the task', () => {
    const existing = [
      makeAttachment({ storageId }),
      makeAttachment({ _id: 'att-2' as Id<'taskAttachments'>, storageId: storageId2, sortOrder: 1 }),
    ]
    expect(dedupeStorageIds([storageId, storageId, storageId2])).toEqual([storageId, storageId2])
    expect(prepareStorageIdsForAttach(existing, [storageId, storageId2, 'storage-3' as Id<'_storage'>])).toEqual([
      'storage-3',
    ])
    expect(prepareStorageIdsForAttach([], [storageId], storageId)).toEqual([])
  })

  it('counts orphan legacy imageStorageId toward effective attachment total', () => {
    expect(effectiveAttachmentCount([], storageId)).toBe(1)
    expect(effectiveAttachmentCount([makeAttachment({ storageId })], storageId)).toBe(1)
    expect(effectiveAttachmentCount([makeAttachment()], storageId2)).toBe(2)
  })

  it('picks the first image by sortOrder for legacy mirror', () => {
    const attachments = [
      makeAttachment({ _id: 'att-2' as Id<'taskAttachments'>, kind: 'file', sortOrder: 0 }),
      makeAttachment({ _id: 'att-3' as Id<'taskAttachments'>, storageId: storageId2, sortOrder: 1 }),
    ]
    expect(firstImageStorageIdBySortOrder(attachments)).toBe(storageId2)
  })

  it('computes the next attachment sort order', () => {
    expect(nextAttachmentSortOrder([])).toBe(0)
    expect(nextAttachmentSortOrder([makeAttachment({ sortOrder: 2 })])).toBe(3)
  })

  it('resolves attachment fields from storage metadata', async () => {
    const ctx = makeResolveCtx({
      contentType: 'image/png',
      size: 2048,
    })

    const fields = await resolveAttachmentFields(ctx as never, { storageId })
    expect(fields).toMatchObject({
      storageId,
      kind: 'image',
      contentType: 'image/png',
      sizeBytes: 2048,
    })
  })

  it('normalizes octet-stream via fileName extension', async () => {
    const ctx = makeResolveCtx({
      contentType: 'application/octet-stream',
      size: 512,
    })

    const fields = await resolveAttachmentFields(ctx as never, {
      storageId,
      contentType: 'application/octet-stream',
      fileName: 'notes.md',
    })
    expect(fields).toMatchObject({
      kind: 'file',
      contentType: 'text/markdown',
      fileName: 'notes.md',
    })
  })

  it('uses upload provenance when storage MIME is missing', async () => {
    const ctx = makeResolveCtx({ size: 256 }, { contentType: 'text/plain', fileName: 'memo.txt' })

    const fields = await resolveAttachmentFields(ctx as never, { storageId })
    expect(fields).toMatchObject({
      kind: 'file',
      contentType: 'text/plain',
      fileName: 'memo.txt',
    })
  })

  it('accepts readable text/* MIME types from storage metadata', async () => {
    const ctx = makeResolveCtx({
      contentType: 'text/tab-separated-values',
      size: 128,
    })

    const fields = await resolveAttachmentFields(ctx as never, { storageId })
    expect(fields.contentType).toBe('text/tab-separated-values')
    expect(fields.kind).toBe('file')
  })

  it('rejects a file storage would serve as HTML', async () => {
    const ctx = makeResolveCtx({ contentType: 'text/html', size: 128 })

    await expect(resolveAttachmentFields(ctx as never, { storageId })).rejects.toThrow(ConvexError)
  })

  it('rejects a file storage would serve as HTML even when the client declares a PDF', async () => {
    const ctx = makeResolveCtx({ contentType: 'text/html; charset=utf-8', size: 128 })

    await expect(
      resolveAttachmentFields(ctx as never, { storageId, contentType: 'application/pdf', fileName: 'report.pdf' }),
    ).rejects.toThrow(ConvexError)
  })

  it('keys the attachment on the stored type, not the declared one', async () => {
    const ctx = makeResolveCtx({ contentType: 'image/png', size: 128 })

    const fields = await resolveAttachmentFields(ctx as never, { storageId, contentType: 'application/pdf' })
    expect(fields.contentType).toBe('image/png')
    expect(fields.kind).toBe('image')
  })

  it('falls back to the declared type when storage only knows generic bytes', async () => {
    const ctx = makeResolveCtx({ contentType: 'application/octet-stream', size: 128 })

    const fields = await resolveAttachmentFields(ctx as never, { storageId, fileName: 'notes.md' })
    expect(fields.contentType).toBe('text/markdown')
  })

  it('rejects attach when storage metadata is missing', async () => {
    const ctx = makeResolveCtx(null)

    await expect(resolveAttachmentFields(ctx as never, { storageId, sizeBytes: 1024 })).rejects.toThrow(ConvexError)
  })

  it('rejects zero-byte storage metadata', async () => {
    const ctx = makeResolveCtx({
      contentType: 'image/png',
      size: 0,
    })

    await expect(resolveAttachmentFields(ctx as never, { storageId })).rejects.toThrow(ConvexError)
  })

  it('enforces size cap from storage metadata even when caller sizeBytes is smaller', async () => {
    const ctx = makeResolveCtx({
      contentType: 'image/png',
      size: MAX_ATTACHMENT_BYTES + 1,
    })

    await expect(resolveAttachmentFields(ctx as never, { storageId, sizeBytes: 1024 })).rejects.toThrow(ConvexError)
  })

  it('syncPrimaryImageAttachmentMirror inserts a sortOrder 0 image row', async () => {
    const insert = vi.fn(async () => 'att-new' as Id<'taskAttachments'>)
    const deleteFn = vi.fn(async () => undefined)
    const ctx = {
      db: {
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => []),
            first: vi.fn(async () => null),
          })),
        })),
        insert,
        delete: deleteFn,
        patch: vi.fn(async () => undefined),
        system: {
          get: vi.fn(async () => ({
            contentType: 'image/jpeg',
            size: 512,
          })),
        },
      },
    }

    await syncPrimaryImageAttachmentMirror(ctx as never, taskId, storageId)
    expect(insert).toHaveBeenCalledWith(
      'taskAttachments',
      expect.objectContaining({
        taskId,
        storageId,
        kind: 'image',
        sortOrder: 0,
      }),
    )
  })

  it('syncPrimaryImageAttachmentMirror reindexes when sortOrder 0 is a non-image', async () => {
    const fileAtZero = makeAttachment({
      _id: 'att-file' as Id<'taskAttachments'>,
      kind: 'file',
      contentType: 'application/pdf',
      sortOrder: 0,
    })
    const insert = vi.fn(async () => 'att-new' as Id<'taskAttachments'>)
    const patch = vi.fn(async () => undefined)
    const ctx = {
      db: {
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => [fileAtZero]),
            first: vi.fn(async () => null),
          })),
        })),
        insert,
        delete: vi.fn(async () => undefined),
        patch,
        system: {
          get: vi.fn(async () => ({
            contentType: 'image/jpeg',
            size: 512,
          })),
        },
      },
    }

    await syncPrimaryImageAttachmentMirror(ctx as never, taskId, storageId2)
    expect(patch).toHaveBeenCalledWith(fileAtZero._id, { sortOrder: 1 })
    expect(insert).toHaveBeenCalledWith(
      'taskAttachments',
      expect.objectContaining({
        storageId: storageId2,
        sortOrder: 0,
      }),
    )
  })

  it('syncPrimaryImageAttachmentMirror promotes an existing non-primary image', async () => {
    const fileAtZero = makeAttachment({
      _id: 'att-file' as Id<'taskAttachments'>,
      kind: 'file',
      contentType: 'application/pdf',
      sortOrder: 0,
    })
    const imageAtOne = makeAttachment({
      _id: 'att-image' as Id<'taskAttachments'>,
      storageId: storageId2,
      sortOrder: 1,
    })
    const patch = vi.fn(async () => undefined)
    const ctx = {
      db: {
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => [fileAtZero, imageAtOne]),
            first: vi.fn(async () => null),
          })),
        })),
        patch,
        delete: vi.fn(async () => undefined),
        insert: vi.fn(async () => 'att-new' as Id<'taskAttachments'>),
        system: {
          get: vi.fn(async () => ({
            contentType: 'image/jpeg',
            size: 512,
          })),
        },
      },
    }

    await syncPrimaryImageAttachmentMirror(ctx as never, taskId, storageId2)
    expect(patch).toHaveBeenCalledWith(imageAtOne._id, { sortOrder: 0 })
    expect(patch).toHaveBeenCalledWith(fileAtZero._id, { sortOrder: 1 })
  })

  it('syncPrimaryImageAttachmentMirror rejects non-image storage on insert', async () => {
    const ctx = {
      db: {
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => []),
            first: vi.fn(async () => null),
          })),
        })),
        delete: vi.fn(async () => undefined),
        patch: vi.fn(async () => undefined),
        insert: vi.fn(async () => 'att-new' as Id<'taskAttachments'>),
        system: {
          get: vi.fn(async () => ({
            contentType: 'application/pdf',
            size: 512,
          })),
        },
      },
    }

    await expect(syncPrimaryImageAttachmentMirror(ctx as never, taskId, storageId)).rejects.toThrow(ConvexError)
  })

  it('syncPrimaryImageAttachmentMirror rejects promoting a file attachment', async () => {
    const fileAttachment = makeAttachment({
      kind: 'file',
      contentType: 'application/pdf',
      sortOrder: 1,
    })
    const ctx = {
      db: {
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => [fileAttachment]),
            first: vi.fn(async () => null),
          })),
        })),
      },
    }

    await expect(syncPrimaryImageAttachmentMirror(ctx as never, taskId, storageId)).rejects.toThrow(ConvexError)
  })

  it('syncPrimaryImageAttachmentMirror removes mirrored rows when imageStorageId is cleared', async () => {
    const existing = makeAttachment()
    const deleteFn = vi.fn(async () => undefined)
    const ctx = {
      db: {
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => [existing]),
            first: vi.fn(async () => null),
          })),
        })),
        delete: deleteFn,
      },
      scheduler: { runAfter: vi.fn(async () => undefined) },
    }

    await syncPrimaryImageAttachmentMirror(ctx as never, taskId, null, storageId)
    expect(deleteFn).toHaveBeenCalledWith(existing._id)
    expect(ctx.scheduler.runAfter).toHaveBeenCalledWith(0, expect.anything(), { storageIds: [existing.storageId] })
  })

  it('copyAttachmentsToTask duplicates attachment rows onto a new task', async () => {
    const targetTaskId = 'task-2' as Id<'tasks'>
    const sourceRows = [
      makeAttachment({ _id: 'att-1' as Id<'taskAttachments'>, sortOrder: 0 }),
      makeAttachment({
        _id: 'att-2' as Id<'taskAttachments'>,
        storageId: storageId2,
        kind: 'file',
        contentType: 'application/pdf',
        sortOrder: 1,
      }),
    ]
    const insert = vi.fn(async () => 'att-copy' as Id<'taskAttachments'>)
    const ctx = {
      db: {
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => sourceRows),
            first: vi.fn(async () => null),
          })),
        })),
        insert,
      },
    }

    const copied = await copyAttachmentsToTask(ctx as never, taskId, targetTaskId)
    expect(copied).toBe(2)
    expect(insert).toHaveBeenCalledTimes(2)
    expect(insert).toHaveBeenCalledWith(
      'taskAttachments',
      expect.objectContaining({
        taskId: targetTaskId,
        storageId,
        sortOrder: 0,
      }),
    )
  })

  it('insertTaskCopyingAttachments derives imageStorageId after copying attachments', async () => {
    const targetTaskId = 'task-2' as Id<'tasks'>
    const sourceRows = [
      makeAttachment({ _id: 'att-1' as Id<'taskAttachments'>, sortOrder: 0 }),
      makeAttachment({
        _id: 'att-2' as Id<'taskAttachments'>,
        storageId: storageId2,
        kind: 'file',
        contentType: 'application/pdf',
        sortOrder: 1,
      }),
    ]
    const insert = vi.fn(async (table: string) => {
      if (table === 'tasks') return targetTaskId
      return 'att-copy' as Id<'taskAttachments'>
    })
    const patch = vi.fn(async () => undefined)
    const ctx = {
      db: {
        get: vi.fn(async (id: Id<'tasks'>) =>
          id === taskId ? ({ _id: taskId, _creationTime: 1, imageStorageId: storageId } as Doc<'tasks'>) : null,
        ),
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => sourceRows),
            first: vi.fn(async () => null),
          })),
        })),
        insert,
        patch,
        system: {
          get: vi.fn(async () => ({
            contentType: 'image/jpeg',
            size: 512,
          })),
        },
      },
    }

    const newId = await insertTaskCopyingAttachments(ctx as never, taskId, {
      title: 'Detached',
      imageStorageId: 'stale-image' as Id<'_storage'>,
    })

    expect(newId).toBe(targetTaskId)
    expect(insert).toHaveBeenCalledWith('tasks', { title: 'Detached' })
    expect(patch).toHaveBeenCalledWith(targetTaskId, {
      imageStorageId: storageId,
      updatedAt: expect.any(Number),
    })
  })

  it('insertTaskCopyingAttachments backfills orphan legacy image on source before copy', async () => {
    const targetTaskId = 'task-2' as Id<'tasks'>
    const backfilledRow = makeAttachment({ _id: 'att-backfill' as Id<'taskAttachments'> })
    let listCalls = 0
    const insert = vi.fn(async (table: string) => {
      if (table === 'tasks') return targetTaskId
      return 'att-backfill' as Id<'taskAttachments'>
    })
    const ctx = {
      db: {
        get: vi.fn(async (id: Id<'tasks'>) =>
          id === taskId ? ({ _id: taskId, _creationTime: 1, imageStorageId: storageId } as Doc<'tasks'>) : null,
        ),
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => {
              listCalls += 1
              return listCalls === 1 ? [] : [backfilledRow]
            }),
            first: vi.fn(async () => null),
          })),
        })),
        insert,
        patch: vi.fn(async () => undefined),
        system: {
          get: vi.fn(async () => ({
            contentType: 'image/jpeg',
            size: 512,
          })),
        },
      },
    }

    await insertTaskCopyingAttachments(ctx as never, taskId, { title: 'Detached' })

    expect(insert).toHaveBeenCalledWith(
      'taskAttachments',
      expect.objectContaining({
        taskId,
        storageId,
        kind: 'image',
        sortOrder: 0,
      }),
    )
    expect(insert).toHaveBeenCalledWith(
      'taskAttachments',
      expect.objectContaining({
        taskId: targetTaskId,
        storageId,
      }),
    )
  })

  it('deleteAllAttachmentsForTask removes every attachment row', async () => {
    const rows = [
      makeAttachment({ _id: 'att-1' as Id<'taskAttachments'> }),
      makeAttachment({ _id: 'att-2' as Id<'taskAttachments'>, storageId: storageId2, sortOrder: 1 }),
    ]
    const deleteFn = vi.fn(async () => undefined)
    const ctx = {
      db: {
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            collect: vi.fn(async () => rows),
            first: vi.fn(async () => null),
          })),
        })),
        delete: deleteFn,
      },
      scheduler: { runAfter: vi.fn(async () => undefined) },
    }

    const deleted = await deleteAllAttachmentsForTask(ctx as never, taskId)
    expect(deleted).toBe(2)
    expect(deleteFn).toHaveBeenCalledTimes(2)
    expect(ctx.scheduler.runAfter).toHaveBeenCalledWith(0, expect.anything(), {
      storageIds: [rows[0].storageId, rows[1].storageId],
    })
  })
})
