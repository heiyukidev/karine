// @vitest-environment edge-runtime
import { convexTest } from 'convex-test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import schema from './schema'
import { api } from './_generated/api'

const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts'])

const TZ = 'Africa/Tunis'
// Monday 2026-11-23 15:00 in Tunis (UTC+1).
const NOW = Date.UTC(2026, 10, 23, 14, 0)
const DAY = 24 * 60 * 60 * 1000

const owner = { subject: 'clerk_owner' }

const setUp = async () => {
  const t = convexTest(schema, modules)
  const orgId = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert('users', {
      clerkId: owner.subject,
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
      isActive: true,
      isBlocked: false,
      isEmailValid: true,
      isAgreeingToTermsOfService: true,
    })
    const orgId = await ctx.db.insert('orgs', { name: 'Home', ownerIds: [ownerId], isActive: true })
    const inboxId = await ctx.db.insert('teams', {
      name: 'Inbox',
      orgId,
      memberIds: [ownerId],
      ownerIds: [ownerId],
      isActive: true,
      isDeletable: false,
    })
    await ctx.db.insert('teamMemberLinks', { userId: ownerId, teamId: inboxId })
    return orgId
  })
  const asOwner = t.withIdentity(owner)
  await asOwner.mutation(api.habitLedger.create, { orgId, title: 'Gym', rrule: 'FREQ=WEEKLY', target: 2, timezone: TZ })
  return { asOwner, orgId }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('The Habit ledger on the query clock', () => {
  it('answers as of the asOfMs the client sends, and the server clock only when it sends none', async () => {
    const { asOwner, orgId } = await setUp()
    const [thisWeek] = await asOwner.query(api.habitLedger.ledger, { orgId })

    vi.setSystemTime(NOW + 7 * DAY)
    const [asOfSent] = await asOwner.query(api.habitLedger.ledger, { orgId, asOfMs: NOW })
    const [serverClock] = await asOwner.query(api.habitLedger.ledger, { orgId })

    expect(asOfSent?.periodStartMs).toBe(thisWeek?.periodStartMs)
    expect(serverClock?.periodStartMs).toBe((thisWeek?.periodStartMs ?? 0) + 7 * DAY)
  })
})
