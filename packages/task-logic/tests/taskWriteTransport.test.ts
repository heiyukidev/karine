import { describe, expect, it, vi } from 'vitest'
import {
  createTaskWriteTransport,
  WEB_WRITE_HELD_BLOCKED,
  WebWriteHeldBlocked,
  webWriteHeldGates,
  webWriteHeldReady,
  type BrowserWriteJournalEntry,
  type TaskWriteBackend,
} from '../writes'

const CREATE_INPUT = { title: 'Buy milk', teamId: 'team_inbox' }

describe('createTaskWriteTransport onlineConvex', () => {
  it('returns the server task id from create and passes the capture input through', async () => {
    const create = vi.fn(async () => ({ _id: 'task_server', id: 'task_server' }))
    const transport = createTaskWriteTransport({
      kind: 'onlineConvex',
      create,
      update: async () => null,
    })

    await expect(transport.createTitleOnly(CREATE_INPUT)).resolves.toEqual({ id: 'task_server' })
    expect(create).toHaveBeenCalledWith(CREATE_INPUT)
  })

  it('passes edit args through and returns the server title and tags', async () => {
    const update = vi.fn(async () => ({ title: 'Normalized', tagIds: ['tag_1'] }))
    const transport = createTaskWriteTransport({
      kind: 'onlineConvex',
      create: async () => ({ id: 'task_server' }),
      update,
    })
    const args = { taskId: 'task_server', title: 'Normalized', description: '', tagIds: ['tag_1'] }

    await expect(transport.persistEdit(args)).resolves.toEqual({ title: 'Normalized', tagIds: ['tag_1'] })
    expect(update).toHaveBeenCalledWith(args)
  })

  it('records a journal after the server settles without changing the id or a list read', async () => {
    const lists = [{ id: 'task_server', title: 'Buy milk' }]
    const journal: BrowserWriteJournalEntry[] = []
    const readLists = () => lists
    const transport = createTaskWriteTransport({
      kind: 'onlineConvex',
      create: async () => ({ id: 'task_server' }),
      update: async () => ({ title: 'Buy milk', tagIds: [] }),
      journal: {
        record: (entry) => {
          journal.push(entry)
        },
      },
    })

    const before = readLists()
    await expect(transport.createTitleOnly(CREATE_INPUT)).resolves.toEqual({ id: 'task_server' })
    await expect(
      transport.persistEdit({ taskId: 'task_server', title: 'Buy milk', description: '', tagIds: [] }),
    ).resolves.toEqual({ title: 'Buy milk', tagIds: [] })

    expect(journal).toEqual([
      { kind: 'create', id: 'task_server' },
      { kind: 'edit', id: 'task_server' },
    ])
    expect(readLists()).toEqual(before)
  })

  it('does not journal when create fails', async () => {
    const record = vi.fn()
    const transport = createTaskWriteTransport({
      kind: 'onlineConvex',
      create: async () => {
        throw new Error('offline')
      },
      update: async () => null,
      journal: { record },
    })

    await expect(transport.createTitleOnly(CREATE_INPUT)).rejects.toThrow('offline')
    expect(record).not.toHaveBeenCalled()
  })
})

describe('createTaskWriteTransport held', () => {
  it('stays closed until Convex Create-id and the shared package are ready', () => {
    expect(webWriteHeldGates.convexCreateId).toBe(true)
    expect(webWriteHeldGates.sharedPendingWritePackage).toBe(false)
    expect(webWriteHeldReady).toBe(false)
    expect(() =>
      createTaskWriteTransport({
        kind: 'sharedLocalCommit',
        commit: { commit: async () => ({ id: 'local_1' }) },
      } as unknown as TaskWriteBackend),
    ).toThrow(WebWriteHeldBlocked)
    expect(() =>
      createTaskWriteTransport({
        kind: 'sharedLocalCommit',
        commit: { commit: async () => ({ id: 'local_1' }) },
      } as unknown as TaskWriteBackend),
    ).toThrow(WEB_WRITE_HELD_BLOCKED)
  })
})
