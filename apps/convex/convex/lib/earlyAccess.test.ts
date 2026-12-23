import { describe, expect, it } from 'vitest'

import { EARLY_ACCESS_SIGNUPS_PER_HOUR, parseEarlyAccessSignup, recordEarlyAccessSignupHandler } from './earlyAccess'

describe('parseEarlyAccessSignup', () => {
  it('lowercases and trims the email and keeps placement and page', () => {
    expect(
      parseEarlyAccessSignup({ email: '  Sam@Example.COM ', placement: 'hero', pageUrl: 'https://karine.invalid/' }),
    ).toEqual({ email: 'sam@example.com', placement: 'hero', pageUrl: 'https://karine.invalid/' })
  })

  it('rejects a missing or malformed email', () => {
    expect(parseEarlyAccessSignup({})).toBeNull()
    expect(parseEarlyAccessSignup({ email: 'not-an-email' })).toBeNull()
    expect(parseEarlyAccessSignup({ email: 42 })).toBeNull()
    expect(parseEarlyAccessSignup(null)).toBeNull()
  })

  it('drops blank and non-string optional fields', () => {
    expect(parseEarlyAccessSignup({ email: 'a@b.co', placement: '  ', pageUrl: 3 })).toEqual({
      email: 'a@b.co',
      placement: undefined,
      pageUrl: undefined,
    })
  })
})

describe('recordEarlyAccessSignupHandler', () => {
  const ctxWith = (rows: { email: string }[], signupsInLastHour = 0) => {
    const inserted: unknown[] = []
    const ctx = {
      db: {
        query: () => ({
          withIndex: (name: string, fn: (q: { eq: (f: string, v: string) => string; gt: () => void }) => string) =>
            name === 'by_email'
              ? {
                  unique: async () =>
                    rows.find((row) => row.email === fn({ eq: (_f, value) => value, gt: () => {} })) ?? null,
                }
              : { take: async (n: number) => Array.from({ length: Math.min(n, signupsInLastHour) }) },
        }),
        insert: async (_table: string, doc: unknown) => {
          inserted.push(doc)
          return 'id'
        },
      },
    }
    return { ctx: ctx as never, inserted }
  }

  it('stores a new email', async () => {
    const { ctx, inserted } = ctxWith([])
    expect(await recordEarlyAccessSignupHandler(ctx, { email: 'a@b.co', placement: 'hero' })).toBe('stored')
    expect(inserted).toEqual([{ email: 'a@b.co', placement: 'hero' }])
  })

  it('keeps the first row when the email signs up again', async () => {
    const { ctx, inserted } = ctxWith([{ email: 'a@b.co' }])
    expect(await recordEarlyAccessSignupHandler(ctx, { email: 'a@b.co', placement: 'closing' })).toBe('duplicate')
    expect(inserted).toEqual([])
  })

  it('refuses new emails once the hourly ceiling is reached', async () => {
    const { ctx, inserted } = ctxWith([], EARLY_ACCESS_SIGNUPS_PER_HOUR)
    expect(await recordEarlyAccessSignupHandler(ctx, { email: 'new@b.co' })).toBe('limited')
    expect(inserted).toEqual([])
  })
})
