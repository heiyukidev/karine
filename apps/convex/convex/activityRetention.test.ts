// @vitest-environment edge-runtime
import { convexTest } from 'convex-test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import schema from './schema'
import { internal } from './_generated/api'
import { ACTIVITY_RETENTION_MS } from './activityRetention'

const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts'])

const DAY_MS = 24 * 60 * 60 * 1000

afterEach(() => {
  vi.useRealTimers()
})

describe('Activity retention', () => {
  it('deletes rows older than 90 days, page after page, and keeps the newer ones', async () => {
    vi.useFakeTimers()
    const start = Date.UTC(2026, 0, 1)
    vi.setSystemTime(start)
    const t = convexTest(schema, modules)
    const { userId, orgId } = await t.run(async (ctx) => {
      const userId = await ctx.db.insert('users', {
        clerkId: 'clerk_retention',
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: 'ada@example.com',
        isActive: true,
        isBlocked: false,
        isEmailValid: true,
        isAgreeingToTermsOfService: true,
      })
      const orgId = await ctx.db.insert('orgs', { name: 'Home', ownerIds: [userId], isActive: true })
      return { userId, orgId }
    })
    const insertRows = async (count: number) =>
      await t.run(async (ctx) => {
        for (let index = 0; index < count; index += 1) {
          await ctx.db.insert('activity', {
            userId,
            orgId,
            actor: { kind: 'you' },
            effects: [],
            at: Date.now(),
          })
        }
      })

    // More old rows than one page, so the purge has to schedule its next run.
    await insertRows(300)
    vi.setSystemTime(start + ACTIVITY_RETENTION_MS - DAY_MS)
    await insertRows(2)
    vi.setSystemTime(start + ACTIVITY_RETENTION_MS + DAY_MS)

    await t.mutation(internal.activityRetention.purgeExpired, {})
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    const left = await t.run(async (ctx) => await ctx.db.query('activity').collect())
    expect(left).toHaveLength(2)
    expect(left.every((row) => row._creationTime >= start + ACTIVITY_RETENTION_MS - DAY_MS)).toBe(true)
  })
})
