import { assign, get, isArray, isFinite, omit } from 'lodash'
import {
  ExternalTaskSourceKind,
  parseExternalTaskSourceKind,
  parsePriority,
  parseTaskStatus,
  type Task,
} from '@karine/types'
import {
  normalizeExceptionOccurrences,
  type RecurrenceConfig,
  type TrackingConfig,
  type TrackingInterval,
} from '@karine/types/series'

/** Persistence leftover: Convex `habit` still stores Tracking Start until leftoverFieldCutover. */
type TrackingPersistence = {
  trackingIntervals?: TrackingInterval[]
  trackingStartAt?: number
}

export function trackingFromPersistence(raw?: TrackingPersistence | null): TrackingConfig | undefined {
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

/** Maps Recurrence Config. Strips unknown leftover `frequency` / `exceptionDates` if a row still carries them. */
export function recurrenceFromPersistence(raw?: unknown): RecurrenceConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const recurrence = omit(raw, ['frequency', 'exceptionDates']) as RecurrenceConfig
  const exceptionOccurrences = get(recurrence, 'exceptionOccurrences')
  if (!isArray(exceptionOccurrences)) return recurrence
  return assign({}, recurrence, {
    exceptionOccurrences: normalizeExceptionOccurrences(exceptionOccurrences),
  })
}

const trackingFromRow = (raw: unknown): TrackingConfig | undefined => {
  if (!raw || typeof raw !== 'object') return undefined
  return trackingFromPersistence(raw as { trackingIntervals?: TrackingInterval[] })
}

const externalSourceFromRow = (row: unknown): Task['externalSource'] | undefined => {
  const eventId = get(row, ['googleEvent', 'eventId'])
  if (typeof eventId === 'string' && eventId !== '') {
    return { kind: ExternalTaskSourceKind.GoogleEvent }
  }
  const kind = parseExternalTaskSourceKind(get(row, ['externalSource', 'kind']))
  return kind ? { kind } : undefined
}

export function fromConvexTask(row: unknown): Task {
  const id = String(get(row, '_id') ?? get(row, 'id') ?? '')
  const createdAt = (get(row, '_creationTime') ?? get(row, 'createdAt')) as number | undefined

  return {
    id,
    createdAt,
    title: String(get(row, 'title') ?? ''),
    description: get(row, 'description') as string | undefined,
    status: parseTaskStatus(get(row, 'status')),
    ownerId: String(get(row, 'ownerId') ?? ''),
    teamId: String(get(row, 'teamId') ?? ''),
    parentId: get(row, 'parentId') as string | undefined,
    tagIds: get(row, 'tagIds') as string[] | undefined,
    priority: parsePriority(get(row, 'priority')),
    dueTime: get(row, 'dueTime') as number | undefined,
    endTime: get(row, 'endTime') as number | undefined,
    originalOccurrenceDueTime: get(row, 'originalOccurrenceDueTime') as number | undefined,
    externalSource: externalSourceFromRow(row),
    completedAt: get(row, 'completedAt') as number | undefined,
    imageStorageId: get(row, 'imageStorageId') as string | undefined,
    recurrence: recurrenceFromPersistence(get(row, 'recurrence')),
    tracking: trackingFromRow(get(row, 'tracking')),
  }
}

const calendarNameFromRow = (row: unknown): string | undefined => {
  const calendarName = get(row, 'calendarName') ?? get(row, ['googleEvent', 'calendarName'])
  return typeof calendarName === 'string' ? calendarName : undefined
}

/** Client-only projection of a Convex task row. Domain Task plus calendarName; no googleEvent. */
export type ConvexClientTask = Task & {
  calendarName?: string
}

export function fromConvexTaskClient(row: unknown): ConvexClientTask {
  const task = fromConvexTask(row)
  const calendarName = calendarNameFromRow(row)
  return calendarName === undefined ? task : assign({}, task, { calendarName })
}
