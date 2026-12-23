import { getOriginalEventId } from '@karine/types/google-event'
import { compact, filter, find, flatMap, includes, map, sortBy, uniq, uniqBy } from 'lodash'
import type { QueryCtx } from '../_generated/server'
import type { ConvexTaskDoc } from './taskDoc'

export { getOriginalEventId }

export type FindByGoogleEventInnerArgs = {
  ownerId: string
  fallbackOwnerId?: string
  eventId: string
  seriesId?: string
  instanceStartTimeUnix?: number
  sourceEventId?: string
  recurringEventId?: string
  originalStartTimeUnix?: number
  eventStartTimeUnix?: number
}

export type FindByGoogleEventInnerResult = { task: ConvexTaskDoc; strategy: string }

export const matchesCalendarIdentity = (
  task: Pick<ConvexTaskDoc, 'googleEvent'>,
  calendarId: string,
  googleCalendarId?: string,
): boolean => {
  if (googleCalendarId && task.googleEvent?.googleCalendarId) {
    return task.googleEvent.googleCalendarId === googleCalendarId
  }
  return task.googleEvent?.calendarId === calendarId
}

export const findByGoogleEventInner = async (
  ctx: QueryCtx,
  args: FindByGoogleEventInnerArgs,
): Promise<FindByGoogleEventInnerResult | null> => {
  const ownerCandidates = compact(uniq([args.ownerId, args.fallbackOwnerId]))
  const isOwner = (ownerId: string) => includes(ownerCandidates, ownerId)

  if (args.seriesId && args.instanceStartTimeUnix) {
    const results = await ctx.db
      .query('tasks')
      .withIndex('by_googleEvent_seriesId', (q) =>
        q.eq('googleEvent.seriesId', args.seriesId).eq('googleEvent.instanceStartTimeUnix', args.instanceStartTimeUnix),
      )
      .collect()
    const match = find(results, (t) => isOwner(t.ownerId))
    if (match) return { task: match, strategy: 'googleCanonical' }
  }

  const ownerTaskSets = await Promise.all(
    map(ownerCandidates, (oid) =>
      ctx.db
        .query('tasks')
        .withIndex('by_ownerId', (q) => q.eq('ownerId', oid))
        .collect(),
    ),
  )
  const ownerTasks = uniqBy(flatMap(ownerTaskSets), (t) => t._id as string)

  if (args.recurringEventId && args.originalStartTimeUnix) {
    const match = find(
      ownerTasks,
      (t) =>
        t.googleEvent?.recurringEventId === args.recurringEventId &&
        t.googleEvent?.originalStartTimeUnix === args.originalStartTimeUnix,
    )
    if (match) return { task: match, strategy: 'canonicalLegacy' }
  }

  if (args.sourceEventId) {
    const candidates = filter(ownerTasks, (t) => t.googleEvent?.sourceEventId === args.sourceEventId)
    if (candidates.length === 1) return { task: candidates[0], strategy: 'googleSourceEventId' }
    if (candidates.length > 1) {
      const original = find(candidates, (t) => t.googleEvent?.isTheOriginalTask !== false)
      return {
        task: original ?? candidates[0],
        strategy: 'googleSourceEventId',
      }
    }
  }

  {
    const candidates = filter(ownerTasks, (t) => t.googleEvent?.eventId === args.eventId)
    if (candidates.length === 1) return { task: candidates[0], strategy: 'exactEventId' }
    if (candidates.length > 1) {
      const original = find(candidates, (t) => t.googleEvent?.isTheOriginalTask !== false)
      return {
        task: original ?? candidates[0],
        strategy: 'exactEventId',
      }
    }
  }

  const activeOrCompleted = filter(ownerTasks, (t) => t.status !== 'archived' && t.status !== 'deleted')

  if (args.seriesId) {
    const candidates = filter(activeOrCompleted, (t) => t.googleEvent?.seriesId === args.seriesId)
    if (candidates.length === 1) return { task: candidates[0], strategy: 'googleSeriesId' }
    if (candidates.length > 1 && args.eventStartTimeUnix) {
      const sorted = sortBy(candidates, (t) => Math.abs((t.dueTime || 0) - args.eventStartTimeUnix!))
      return { task: sorted[0], strategy: 'googleSeriesIdDisambiguated' }
    }
    if (candidates.length > 1) {
      const sorted = sortBy(candidates, (t) => -(t.dueTime || 0))
      return { task: sorted[0], strategy: 'googleSeriesIdStable' }
    }
  }

  if (args.recurringEventId) {
    const candidates = filter(
      activeOrCompleted,
      (t) =>
        t.googleEvent?.eventId === args.recurringEventId || t.googleEvent?.recurringEventId === args.recurringEventId,
    )
    if (candidates.length === 1) return { task: candidates[0], strategy: 'recurringSeriesId' }
    if (candidates.length > 1 && args.eventStartTimeUnix) {
      const sorted = sortBy(candidates, (t) => Math.abs((t.dueTime || 0) - args.eventStartTimeUnix!))
      return { task: sorted[0], strategy: 'recurringSeriesIdDisambiguated' }
    }
    if (candidates.length > 1) {
      const sorted = sortBy(candidates, (t) => -(t.dueTime || 0))
      return { task: sorted[0], strategy: 'recurringSeriesIdStable' }
    }
  }

  if (includes(args.eventId, '_')) {
    const baseEventId = getOriginalEventId(args.eventId)
    if (baseEventId !== args.eventId) {
      const candidates = filter(activeOrCompleted, (t) => t.googleEvent?.eventId === baseEventId)
      if (candidates.length > 0 && args.eventStartTimeUnix) {
        const threshold = 60 * 60 * 1000
        const timeMatch = find(
          candidates,
          (t) => t.dueTime != null && Math.abs(t.dueTime - args.eventStartTimeUnix!) < threshold,
        )
        if (timeMatch) return { task: timeMatch, strategy: 'legacyHeuristic' }

        const dateStr = new Date(args.eventStartTimeUnix).toDateString()
        const dateMatch = find(candidates, (t) => t.dueTime != null && new Date(t.dueTime).toDateString() === dateStr)
        if (dateMatch) return { task: dateMatch, strategy: 'legacyHeuristic' }

        const sorted = sortBy(candidates, (t) => -(t.dueTime || 0))
        return { task: sorted[0], strategy: 'legacyHeuristic' }
      }
    }
  }

  return null
}
