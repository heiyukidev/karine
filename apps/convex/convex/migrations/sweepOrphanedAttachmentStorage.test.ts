import { afterEach, describe, expect, it, vi } from 'vitest'

import * as release from '../lib/attachmentStorageRelease'
import { ORPHAN_SWEEP_MIN_AGE_MS, runPage } from './sweepOrphanedAttachmentStorage'

const startedAt = 10 * ORPHAN_SWEEP_MIN_AGE_MS
const oldFile = (id: string, size = 100) => ({ _id: id, _creationTime: startedAt - 2 * ORPHAN_SWEEP_MIN_AGE_MS, size })
const youngFile = (id: string) => ({ _id: id, _creationTime: startedAt - 1000, size: 50 })
const zeroTotals = { scanned: 0, orphaned: 0, orphanedBytes: 0, skippedYoung: 0 }

const handler = (runPage as unknown as { _handler: (ctx: unknown, args: unknown) => Promise<null> })._handler

const fakeCtx = (files: ReturnType<typeof oldFile>[], isDone = true) => ({
  db: {
    system: {
      query: () => ({ paginate: async () => ({ page: files, isDone, continueCursor: 'next' }) }),
    },
  },
  scheduler: { runAfter: vi.fn(async () => undefined) },
})

describe('sweepOrphanedAttachmentStorage runPage', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('dry run counts orphans without deleting anything and skips young uploads', async () => {
    vi.spyOn(release, 'isAttachmentStorageReferenced').mockImplementation(async (_ctx, id) => id === 'kept')
    const releaseSpy = vi.spyOn(release, 'releaseAttachmentStorageIfUnreferenced')
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)

    await handler(fakeCtx([oldFile('orphan', 300), oldFile('kept'), youngFile('fresh')]), {
      cursor: null,
      dryRun: true,
      startedAt,
      totals: zeroTotals,
    })

    expect(releaseSpy).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith('sweepOrphanedAttachmentStorage done', {
      dryRun: true,
      scanned: 3,
      orphaned: 1,
      orphanedBytes: 300,
      skippedYoung: 1,
    })
  })

  it('real run releases old files and carries totals to the next page', async () => {
    const releaseSpy = vi
      .spyOn(release, 'releaseAttachmentStorageIfUnreferenced')
      .mockImplementation(async (_ctx, id) => id === 'orphan')
    const ctx = fakeCtx([oldFile('orphan', 300), oldFile('kept'), youngFile('fresh')], false)

    await handler(ctx, { cursor: null, dryRun: false, startedAt, totals: zeroTotals })

    expect(releaseSpy).toHaveBeenCalledTimes(2)
    expect(releaseSpy).not.toHaveBeenCalledWith(expect.anything(), 'fresh')
    expect(ctx.scheduler.runAfter).toHaveBeenCalledWith(0, expect.anything(), {
      cursor: 'next',
      dryRun: false,
      startedAt,
      totals: { scanned: 3, orphaned: 1, orphanedBytes: 300, skippedYoung: 1 },
    })
  })
})
