import { filter, get, isArray, isFinite, map } from 'lodash'
import { hasTracking, normalizeTrackingIntervals, seriesState } from '@karine/types/series'
import { v } from 'convex/values'
import type { GenericDatabaseReader } from 'convex/server'
import type { DataModel, Doc } from '../_generated/dataModel'
import { internalMutation } from '../_generated/server'
import { getDocById } from '../lib/getDocById'
import { internal } from '../_generated/api'
import { fromConvexTask } from '../lib/taskDoc'
import { trackingFromIntervals } from '../lib/series'
import { getSeriesTasks } from '../lib/seriesTasks'

export const TRACKING_INTERVALS_CUTOVER_KEY = 'trackingIntervalsCutover_v1'

export const CUTOVER_CLUSTER_START_MS = Date.UTC(2026, 6, 26, 12, 0, 0, 0)
export const CUTOVER_CLUSTER_END_MS = Date.UTC(2026, 6, 28, 12, 0, 0, 0)

const leftoverTrackingFromHabit = (
  habit?: {
    trackingStartAt?: number
    trackingIntervals?: Array<{ startAt: number; endAt?: number }>
  } | null,
) => {
  const intervals = get(habit, 'trackingIntervals')
  if (isArray(intervals) && intervals.length > 0) {
    return { trackingIntervals: intervals }
  }
  const trackingStartAt = get(habit, 'trackingStartAt')
  if (typeof trackingStartAt === 'number' && isFinite(trackingStartAt)) {
    return { trackingIntervals: [{ startAt: trackingStartAt }] }
  }
  return undefined
}

const isKarineOwnedRecurring = (task: unknown) => get(seriesState(fromConvexTask(task)), 'karineOwned')

export const isInCutoverCluster = (trackingStartAt: number) =>
  trackingStartAt >= CUTOVER_CLUSTER_START_MS && trackingStartAt < CUTOVER_CLUSTER_END_MS

export const shouldRestampCutoverTracking = (trackingStartAt: number, rootAnchorStartAt: number) =>
  isInCutoverCluster(trackingStartAt) && trackingStartAt > rootAnchorStartAt

const resolveRootAnchorStartAt = async (
  ctx: { db: GenericDatabaseReader<DataModel> },
  task: Doc<'tasks'>,
): Promise<number> => {
  const rootTaskId = task.recurrence?.rootTaskId ?? task._id
  const root = rootTaskId === task._id ? task : await getDocById(ctx, 'tasks', rootTaskId)
  if (!root) return task._creationTime
  if (typeof root.dueTime === 'number') return root.dueTime
  return root._creationTime
}

/**
 * One page of tracking-interval cutover (100 tasks). Schedules itself until done, then sets migrationFlags.
 *
 * Run once after deploy:
 * `npx convex run migrations/trackingIntervalsCutover:kickoff`
 */
export const runPage = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query('tasks').paginate({
      numItems: 100,
      cursor: args.cursor ?? null,
    })

    for (const doc of page.page) {
      if (!doc.habit) continue

      const habit = doc.habit as {
        trackingStartAt?: number
        trackingIntervals?: Array<{ startAt: number; endAt?: number }>
      }
      const trackingStartAt = habit.trackingStartAt
      if (typeof trackingStartAt !== 'number') continue

      let nextHabit = habit.trackingIntervals?.length
        ? trackingFromIntervals(habit.trackingIntervals)
        : trackingFromIntervals([{ startAt: trackingStartAt }])

      if (isKarineOwnedRecurring(doc)) {
        const anchorStartAt = await resolveRootAnchorStartAt(ctx, doc)
        if (shouldRestampCutoverTracking(trackingStartAt, anchorStartAt)) {
          nextHabit = trackingFromIntervals([{ startAt: anchorStartAt }])

          const rootTaskId = doc.recurrence?.rootTaskId ?? doc._id
          const seriesTasks = await getSeriesTasks(ctx, rootTaskId)
          const membersWithHabit = filter(seriesTasks, (member) =>
            hasTracking(leftoverTrackingFromHabit(get(member, 'habit'))),
          )
          await Promise.all(
            map(membersWithHabit, (member) =>
              member._id === doc._id
                ? Promise.resolve()
                : ctx.db.patch(member._id, {
                    habit: nextHabit,
                  }),
            ),
          )
        }
      }

      const currentIntervals = normalizeTrackingIntervals(leftoverTrackingFromHabit(habit))
      const nextIntervals = normalizeTrackingIntervals(nextHabit)
      if (
        currentIntervals.length !== nextIntervals.length ||
        currentIntervals.some(
          (interval, index) =>
            interval.startAt !== nextIntervals[index]?.startAt || interval.endAt !== nextIntervals[index]?.endAt,
        ) ||
        trackingStartAt !== get(nextHabit, 'trackingIntervals.0.startAt')
      ) {
        await ctx.db.patch(doc._id, { habit: nextHabit })
      }
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.migrations.trackingIntervalsCutover.runPage, {
        cursor: page.continueCursor,
      })
      return
    }

    const existing = await ctx.db
      .query('migrationFlags')
      .withIndex('by_key', (q) => q.eq('key', TRACKING_INTERVALS_CUTOVER_KEY))
      .unique()
    if (existing) {
      await ctx.db.patch(existing._id, { done: true })
    } else {
      await ctx.db.insert('migrationFlags', {
        key: TRACKING_INTERVALS_CUTOVER_KEY,
        done: true,
      })
    }
  },
})

export const kickoff = internalMutation({
  args: {},
  handler: async (ctx) => {
    await ctx.scheduler.runAfter(0, internal.migrations.trackingIntervalsCutover.runPage, { cursor: null })
  },
})
