import { afterEach, describe, expect, it, vi } from 'vitest'
import { find } from 'lodash'
import { ConvexError } from 'convex/values'
import { UPLOAD_RATE_LIMIT_PER_HOUR, UPLOAD_RATE_WINDOW_MS, assertUploadRateLimit } from './uploadRateLimit'

type Row = { _id: string; userId: string; windowStartMs: number; uploadCount: number }

const fakeCtx = () => {
  const rows: Row[] = []
  return {
    rows,
    db: {
      query: () => ({
        withIndex: (_index: string, fn: (q: { eq: (field: string, value: string) => unknown }) => unknown) => {
          let userId = ''
          fn({ eq: (_field, value) => (userId = value) })
          return { unique: async () => find(rows, (row) => row.userId === userId) ?? null }
        },
      }),
      insert: async (_table: string, doc: Omit<Row, '_id'>) => {
        rows.push({ _id: `row_${rows.length}`, ...doc })
      },
      patch: async (id: string, patch: Partial<Row>) => {
        Object.assign(find(rows, (row) => row._id === id)!, patch)
      },
    },
  }
}

describe('assertUploadRateLimit', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('refuses uploads past the hourly cap and allows them again in the next window', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    const ctx = fakeCtx()

    for (let i = 0; i < UPLOAD_RATE_LIMIT_PER_HOUR; i += 1) {
      await assertUploadRateLimit(ctx as never, 'user_1')
    }
    await expect(assertUploadRateLimit(ctx as never, 'user_1')).rejects.toThrow(ConvexError)
    await expect(assertUploadRateLimit(ctx as never, 'user_2')).resolves.toBeUndefined()

    vi.setSystemTime(1_000_000 + UPLOAD_RATE_WINDOW_MS)
    await expect(assertUploadRateLimit(ctx as never, 'user_1')).resolves.toBeUndefined()
  })
})
