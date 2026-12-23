import { fromConvexTask, trackingFromPersistence } from '@karine/task-logic/convex-adapter'
import { priorityRank, type Task } from '@karine/types'
import {
  materializedOccurrence as typesMaterializedOccurrence,
  SERIES_SLOT_MS_MODE,
  seriesSlotMs,
  hasTracking,
  normalizeTrackingIntervals,
  type RecurrenceConfig,
  type TrackingConfig,
  type TrackingInterval,
} from '@karine/types/series'
import { get, omit, orderBy } from 'lodash'

export interface GoogleEventData {
  eventId: string
  calendarId: string
  calendarName?: string
  syncAt?: number
  originalDueDate?: number
  originalRecurrency?: string[]
  originalSummary?: string
  isTheOriginalTask?: boolean
  recurringEventId?: string
  originalStartTimeUnix?: number
  seriesId?: string
  instanceStartTimeUnix?: number
  sourceEventId?: string
  googleAccountId?: string
  googleCalendarId?: string
}

/** Persistence leftover: Convex `habit` still stores `trackingStartAt` for schema/migrations. */
export type ConvexHabitDoc = {
  trackingStartAt?: number
  trackingIntervals?: TrackingInterval[]
  isEnabled?: boolean
  endedAt?: number
}

export const trackingFromConvexHabit = (habit?: ConvexHabitDoc | null): TrackingConfig | undefined =>
  trackingFromPersistence(habit)

/**
 * LEFTOVER-TOLERANT READ (ADR-0016): pre-migration rows may still persist Tracking on the nest
 * `habit`; prefer `tracking`. After `migrations/leftoverFieldCutover` runs on prod and the schema
 * narrows, this reduces to `get(doc, 'tracking')`.
 */
export const trackingPersistenceFromDoc = (
  doc?: { tracking?: TrackingConfig; habit?: ConvexHabitDoc } | null,
): ConvexHabitDoc | TrackingConfig | undefined => get(doc, 'tracking') ?? get(doc, 'habit')

export const trackingFromDoc = (doc?: { tracking?: TrackingConfig; habit?: ConvexHabitDoc } | null) =>
  trackingFromConvexHabit(trackingPersistenceFromDoc(doc))

/** Write-side Tracking value: intervals only — writers never stamp the leftover nest `habit`. */
export const trackingWritePatch = (
  tracking?: TrackingConfig | ConvexHabitDoc | null,
): { tracking?: TrackingConfig } => {
  const config = trackingFromConvexHabit(tracking)
  if (!hasTracking(config)) {
    return { tracking: undefined }
  }
  return {
    tracking: { trackingIntervals: normalizeTrackingIntervals(config) },
  }
}

/** Persistence leftover: Convex `recurrence` still stores Exception Dates (ADR-0002). */
export type ConvexRecurrenceDoc = RecurrenceConfig & { exceptionDates?: number[] }

/**
 * Copy base for inserting a new Task row from an existing one, in the domain shape.
 * LEFTOVER TOLERANCE (ADR-0016): the source row may still carry leftover `habit` / `isTemplate`
 * until `migrations/leftoverFieldCutover` runs on prod; copies must never re-create them. After
 * the migration and schema narrow, the leftover keys drop out of this omit. Create id stays
 * omitted so a retry still finds the original Task.
 * Recurrence is intentionally copied as-is: clone sites rewrite it via `toDomainRecurrenceWrite`.
 */
export const domainTaskCopyFields = (task: ConvexTaskDoc): Record<string, unknown> => {
  const isGoogleLinked = !!task.googleEvent?.eventId
  return {
    ...omit(task, ['_id', '_creationTime', 'habit', 'isTemplate', 'createId']),
    ...(isGoogleLinked ? { tracking: undefined } : trackingWritePatch(trackingPersistenceFromDoc(task))),
  }
}

/** Persistence adapter: Convex identity plus raw status/priority strings on domain Task fields. */
export type ConvexTaskDoc = Omit<
  Task,
  'id' | 'createdAt' | 'status' | 'priority' | 'title' | 'isTemplate' | 'tracking' | 'recurrence' | 'externalSource'
> & {
  _id: string
  _creationTime?: number
  /** Phone Create id stays on the original row. Clones omit it via domainTaskCopyFields. */
  createId?: string
  title?: string
  status: string
  priority?: string
  isTemplate?: boolean
  habit?: ConvexHabitDoc
  tracking?: TrackingConfig
  recurrence?: ConvexRecurrenceDoc
  googleEvent?: GoogleEventData
}

export const canonicalTaskSort = <T extends { dueTime?: number; priority?: string; title?: string }>(tasks: T[]): T[] =>
  orderBy(
    tasks,
    [(t) => t.dueTime ?? Infinity, (t) => priorityRank(t.priority), (t) => (t.title ?? '').toLowerCase()],
    ['asc', 'asc', 'asc'],
  )

export { fromConvexTask, trackingFromPersistence }

export const materializedOccurrence = (task: ConvexTaskDoc) => typesMaterializedOccurrence(fromConvexTask(task))

export const materializedOccurrenceSlot = (task: ConvexTaskDoc): number | undefined =>
  seriesSlotMs(fromConvexTask(task), SERIES_SLOT_MS_MODE.materialized)
