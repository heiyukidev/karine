import { get, isArray, isFinite } from 'lodash'
import { hasTracking } from '@karine/types/series'
import { v } from 'convex/values'
import { internalMutation, type MutationCtx } from '../_generated/server'
import { internal } from '../_generated/api'
import { promoteLeftoverRecurrence, type LeftoverRecurrenceDoc } from '../lib/recurrence'
import type { ConvexHabitDoc, ConvexRecurrenceDoc } from '../lib/taskDoc'

export const LEFTOVER_FIELD_CUTOVER_KEY = 'leftoverFieldCutover_v1'

type LeftoverTaskDocument = {
  dueTime?: number
  isTemplate?: boolean
  googleEvent?: { eventId?: string }
  habit?: ConvexHabitDoc
  tracking?: { trackingIntervals: Array<{ startAt: number; endAt?: number }> }
  recurrence?: LeftoverRecurrenceDoc
}

export type MigratedLeftoverTaskDocument = {
  tracking?: { trackingIntervals: Array<{ startAt: number; endAt?: number }> }
  recurrence?: ConvexRecurrenceDoc
  unresolvedExceptionDates: number[]
}

const isGoogleLinked = (doc: LeftoverTaskDocument) => {
  const eventId = get(doc, ['googleEvent', 'eventId'])
  return typeof eventId === 'string' && eventId !== ''
}

const trackingFromLeftoverPersistence = (
  raw?: ConvexHabitDoc | { trackingIntervals?: Array<{ startAt: number; endAt?: number }> } | null,
) => {
  const intervals = get(raw, 'trackingIntervals')
  if (isArray(intervals) && intervals.length > 0) {
    return { trackingIntervals: intervals }
  }
  const trackingStartAt = get(raw, 'trackingStartAt')
  if (typeof trackingStartAt === 'number' && isFinite(trackingStartAt)) {
    return { trackingIntervals: [{ startAt: trackingStartAt }] }
  }
  return undefined
}

const trackingForDoc = (doc: LeftoverTaskDocument) => {
  if (isGoogleLinked(doc)) return undefined
  const tracking = trackingFromLeftoverPersistence(get(doc, 'tracking') ?? get(doc, 'habit'))
  if (!hasTracking(tracking)) return undefined
  return { trackingIntervals: tracking!.trackingIntervals }
}

/**
 * Target Convex Task document after leftover-field migrate.
 * Does not invent a Tracking Interval when leftover persistence has neither intervals nor Tracking Start.
 */
export const migrateLeftoverTaskDocument = (doc: LeftoverTaskDocument): MigratedLeftoverTaskDocument => {
  const { recurrence, unresolvedExceptionDates } = promoteLeftoverRecurrence(
    get(doc, 'recurrence'),
    get(doc, 'dueTime'),
  )
  const next: MigratedLeftoverTaskDocument = { unresolvedExceptionDates }
  const tracking = trackingForDoc(doc)
  if (tracking) next.tracking = tracking
  if (recurrence) next.recurrence = recurrence
  return next
}

/**
 * One page of leftover-field cutover (100 tasks). Schedules itself until done, then sets migrationFlags.
 */
export const runLeftoverFieldCutoverPage = async (
  ctx: MutationCtx,
  args: { cursor?: string | null },
): Promise<void> => {
  const page = await ctx.db.query('tasks').paginate({
    numItems: 100,
    cursor: args.cursor ?? null,
  })

  for (const doc of page.page) {
    const next = migrateLeftoverTaskDocument(doc)
    const patch: Record<string, unknown> = {
      tracking: next.tracking,
      habit: undefined,
      isTemplate: undefined,
    }
    if (doc.recurrence) {
      patch.recurrence = next.recurrence
    }
    await ctx.db.patch(doc._id, patch as never)
  }

  if (!page.isDone) {
    await ctx.scheduler.runAfter(0, internal.migrations.leftoverFieldCutover.runPage, {
      cursor: page.continueCursor,
    })
    return
  }

  const existing = await ctx.db
    .query('migrationFlags')
    .withIndex('by_key', (q) => q.eq('key', LEFTOVER_FIELD_CUTOVER_KEY))
    .unique()
  if (existing) {
    await ctx.db.patch(existing._id, { done: true })
  } else {
    await ctx.db.insert('migrationFlags', {
      key: LEFTOVER_FIELD_CUTOVER_KEY,
      done: true,
    })
  }
}

/**
 * Run once after deploy:
 * `npx convex run migrations/leftoverFieldCutover:kickoff`
 *
 * Prod kickoff waits for an explicit "deploy prod".
 */
export const runPage = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: runLeftoverFieldCutoverPage,
})

export const kickoff = internalMutation({
  args: {},
  handler: async (ctx) => {
    await ctx.scheduler.runAfter(0, internal.migrations.leftoverFieldCutover.runPage, { cursor: null })
  },
})
