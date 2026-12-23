import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reviewKindsInSeason } from '@karine/task-logic/review-season'
import * as productAnalytics from './lib/productAnalytics'
import { loadReviewSeasonForUser, recordReviewCompletion, updateReviewTimesForUser } from './lib/reviewCompletion'
import { createMultiTableMockCtx } from './tasks.interactions.fixture.test'

const user = { _id: 'user_1', clerkId: 'clerk_user_1' }
const otherUser = { _id: 'user_2', clerkId: 'clerk_user_2' }
/** Friday 2026-01-16 18:00 UTC. */
const FRIDAY_18 = Date.UTC(2026, 0, 16, 18, 0)

const freshCtx = () => createMultiTableMockCtx({ users: [{ ...user }, { ...otherUser }], reviewCompletions: [] }) as any
const currentUser = (ctx: any, id = user._id) => ctx._data.users.find((row: any) => row._id === id)

describe('Review completion', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reads default Review times and no completions for a new user', async () => {
    const ctx = freshCtx()
    expect(await loadReviewSeasonForUser(ctx, currentUser(ctx))).toEqual({
      reviewTimes: {
        startTheDay: { hour: 9, minute: 0 },
        closeOut: { hour: 17, minute: 0 },
        weeklyReview: { weekday: 5, hour: 17, minute: 0 },
      },
      completions: [],
    })
  })

  it('finish and dismiss both record one row per kind, the latest winning', async () => {
    const ctx = freshCtx()
    await recordReviewCompletion(ctx, currentUser(ctx), { kind: 'closeOut', outcome: 'dismissed', nowMs: FRIDAY_18 })
    await recordReviewCompletion(ctx, currentUser(ctx), {
      kind: 'closeOut',
      outcome: 'finished',
      nowMs: FRIDAY_18 + 60_000,
    })
    await recordReviewCompletion(ctx, currentUser(ctx), {
      kind: 'weeklyReview',
      outcome: 'dismissed',
      nowMs: FRIDAY_18,
    })
    await recordReviewCompletion(ctx, currentUser(ctx, otherUser._id), {
      kind: 'startTheDay',
      outcome: 'finished',
      nowMs: FRIDAY_18,
    })

    expect(ctx._data.reviewCompletions).toHaveLength(3)
    const season = await loadReviewSeasonForUser(ctx, currentUser(ctx))
    expect(season.completions).toEqual([
      { kind: 'closeOut', completedAt: FRIDAY_18 + 60_000 },
      { kind: 'weeklyReview', completedAt: FRIDAY_18 },
    ])
    expect(productAnalytics.scheduleDomainEvent).toHaveBeenCalledWith(ctx, {
      distinctId: 'user_1',
      event: 'review_completed',
      properties: { review_kind: 'closeOut', outcome: 'dismissed' },
    })
  })

  it('takes a dismissed kind out of season on every device reading the query', async () => {
    const ctx = freshCtx()
    const read = async () => {
      const season = await loadReviewSeasonForUser(ctx, currentUser(ctx))
      return reviewKindsInSeason({ nowMs: FRIDAY_18 + 60_000, timezone: 'UTC', ...season })
    }
    expect(await read()).toEqual(['startTheDay', 'closeOut', 'weeklyReview'])
    await recordReviewCompletion(ctx, currentUser(ctx), {
      kind: 'weeklyReview',
      outcome: 'dismissed',
      nowMs: FRIDAY_18,
    })
    expect(await read()).toEqual(['startTheDay', 'closeOut'])
  })

  it('saves only the Review times given and keeps the rest', async () => {
    const ctx = freshCtx()
    await updateReviewTimesForUser(ctx, currentUser(ctx), { startTheDay: { hour: 7, minute: 15 } })
    const resolved = await updateReviewTimesForUser(ctx, currentUser(ctx), {
      weeklyReview: { weekday: 7, hour: 19, minute: 0 },
    })

    expect(currentUser(ctx).reviewTimes).toEqual({
      startTheDay: { hour: 7, minute: 15 },
      weeklyReview: { weekday: 7, hour: 19, minute: 0 },
    })
    expect(resolved).toEqual({
      startTheDay: { hour: 7, minute: 15 },
      closeOut: { hour: 17, minute: 0 },
      weeklyReview: { weekday: 7, hour: 19, minute: 0 },
    })
  })

  it('refuses a time that is not a wall clock or a weekday outside 1–7', async () => {
    const ctx = freshCtx()
    await expect(
      updateReviewTimesForUser(ctx, currentUser(ctx), { closeOut: { hour: 25, minute: 0 } }),
    ).rejects.toThrow()
    await expect(
      updateReviewTimesForUser(ctx, currentUser(ctx), { weeklyReview: { weekday: 0, hour: 17, minute: 0 } }),
    ).rejects.toThrow()
    expect(currentUser(ctx).reviewTimes).toBeUndefined()
  })
})
