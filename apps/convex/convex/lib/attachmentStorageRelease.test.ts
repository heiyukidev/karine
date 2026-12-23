import { describe, expect, it, vi } from 'vitest'
import { filter } from 'lodash'

import type { Id } from '../_generated/dataModel'
import { releaseAttachmentStorageIfUnreferenced, scheduleAttachmentStorageRelease } from './attachmentStorageRelease'
import { removeTaskAttachmentById } from './taskAttachments'

const storageId = 'storage-1' as Id<'_storage'>
const taskId = 'task-1' as Id<'tasks'>

type Tables = {
  taskAttachments?: Array<{ _id: string; taskId?: string; storageId: string }>
  tasks?: Array<{ _id: string; imageStorageId?: string }>
  taskImageUploads?: Array<{ _id: string; storageId: string }>
}

const fieldFor = (table: string) => (table === 'tasks' ? 'imageStorageId' : 'storageId')

const fakeCtx = (tables: Tables, { fileExists = true } = {}) => {
  const rowsMatching = (table: keyof Tables, value: unknown) =>
    filter(tables[table] ?? [], (row) => (row as Record<string, unknown>)[fieldFor(table)] === value)
  const ctx = {
    db: {
      query: (table: keyof Tables) => ({
        withIndex: (_index: string, build: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
          let value: unknown
          build({ eq: (_field, v) => ((value = v), undefined) })
          return {
            first: async () => rowsMatching(table, value)[0] ?? null,
            collect: async () => rowsMatching(table, value),
          }
        },
      }),
      get: vi.fn(async (id: string) => tables.taskAttachments?.find((row) => row._id === id) ?? null),
      delete: vi.fn(async () => undefined),
      system: { get: vi.fn(async () => (fileExists ? { _id: storageId } : null)) },
    },
    storage: { delete: vi.fn(async () => undefined) },
    scheduler: { runAfter: vi.fn(async () => undefined) },
  }
  return ctx
}

describe('releaseAttachmentStorageIfUnreferenced', () => {
  it('deletes the file and its upload registrations once nothing references it', async () => {
    const ctx = fakeCtx({ taskImageUploads: [{ _id: 'upload-1', storageId }] })

    expect(await releaseAttachmentStorageIfUnreferenced(ctx as never, storageId)).toBe(true)

    expect(ctx.storage.delete).toHaveBeenCalledWith(storageId)
    expect(ctx.db.delete).toHaveBeenCalledWith('upload-1')
  })

  it('keeps a file while another task still attaches it, as a Series copy does', async () => {
    const ctx = fakeCtx({
      taskAttachments: [{ _id: 'att-2', taskId: 'task-2', storageId }],
    })

    expect(await releaseAttachmentStorageIfUnreferenced(ctx as never, storageId)).toBe(false)
    expect(ctx.storage.delete).not.toHaveBeenCalled()
    expect(ctx.db.delete).not.toHaveBeenCalled()
  })

  it('keeps a file a task still holds in the legacy imageStorageId field', async () => {
    const ctx = fakeCtx({ tasks: [{ _id: 'task-2', imageStorageId: storageId }] })

    expect(await releaseAttachmentStorageIfUnreferenced(ctx as never, storageId)).toBe(false)
    expect(ctx.storage.delete).not.toHaveBeenCalled()
  })

  it('still clears registrations when the file is already gone', async () => {
    const ctx = fakeCtx({ taskImageUploads: [{ _id: 'upload-1', storageId }] }, { fileExists: false })

    expect(await releaseAttachmentStorageIfUnreferenced(ctx as never, storageId)).toBe(true)
    expect(ctx.storage.delete).not.toHaveBeenCalled()
    expect(ctx.db.delete).toHaveBeenCalledWith('upload-1')
  })
})

describe('scheduleAttachmentStorageRelease', () => {
  it('schedules one deduplicated release and nothing for an empty list', async () => {
    const ctx = fakeCtx({})
    await scheduleAttachmentStorageRelease(ctx as never, [])
    expect(ctx.scheduler.runAfter).not.toHaveBeenCalled()

    await scheduleAttachmentStorageRelease(ctx as never, [storageId, storageId])
    expect(ctx.scheduler.runAfter).toHaveBeenCalledWith(0, expect.anything(), { storageIds: [storageId] })
  })
})

describe('removeTaskAttachmentById', () => {
  it('schedules the removed file for release', async () => {
    const ctx = fakeCtx({ taskAttachments: [{ _id: 'att-1', taskId, storageId }] })

    await removeTaskAttachmentById(ctx as never, taskId, 'att-1' as Id<'taskAttachments'>)

    expect(ctx.db.delete).toHaveBeenCalledWith('att-1')
    expect(ctx.scheduler.runAfter).toHaveBeenCalledWith(0, expect.anything(), { storageIds: [storageId] })
  })
})
