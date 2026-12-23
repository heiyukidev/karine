import { assign, defaultTo, find, get, head, includes, isNil, omitBy, size } from 'lodash'
import { fromConvexTask } from '@karine/task-logic/convex-adapter'
import { parseTaskStatus, TaskStatus } from '@karine/types'
import { getOriginalEventId } from '@karine/types/google-event'
import { SERIES_KIND, seriesState } from '@karine/types/series'
import { getEventTimeUnix } from '../lib/effect/utils/time'

export { getOriginalEventId }

/** Google Calendar Event time (sparse; all-day uses `date`, timed uses `dateTime`). */
export type GoogleTime = {
  date?: string
  dateTime?: string
  timeZone?: string
}

export type GoogleEventStatusAttendee = {
  email?: string
  responseStatus?: string
}

/**
 * Google Calendar Event fetch/persist payload.
 * Google responses are sparse; only fields the fetch/persist path reads are required.
 */
export type GoogleEvent = {
  id: string
  status?: string
  summary?: string
  start?: GoogleTime
  end?: GoogleTime
  attendees?: GoogleEventStatusAttendee[]
  recurrence?: string[]
  recurringEventId?: string
  originalStartTime?: GoogleTime
  startUnix?: number
  endUnix?: number
}

const pausedSeriesKinds = [SERIES_KIND.karinePaused, SERIES_KIND.googleOff]
const COMPLETED_DUE_SHIFT_MS = 60 * 60 * 1000

/** Recurrence `isActive` to write on Google sync: keep Paused Series paused via `seriesState`. */
export function googleSyncPreservedIsActive(row: unknown): boolean {
  return !includes(pausedSeriesKinds, get(seriesState(fromConvexTask(row)), 'kind'))
}

export function googleSyncTaskStatus(row: unknown): TaskStatus {
  return parseTaskStatus(get(row, 'status'))
}

export type GoogleEventTaskPatchEvent = {
  id: string
  summary?: string
  status?: string
  recurrence?: string[]
  recurringEventId?: string
  start?: { timeZone?: string }
}

export type GoogleLinkedTaskShape = {
  recurrence?: { rrule?: string }
  googleEvent?: {
    originalRecurrency?: string[]
    isTheOriginalTask?: boolean
  }
}

export type GoogleEventTaskPatchCanonical = {
  seriesId?: string
  instanceStartTimeUnix?: number
  sourceEventId?: string
}

export type GoogleEventTaskPatchInput = {
  event: GoogleEventTaskPatchEvent
  correspondingTask: unknown
  googleCalendar: { _id?: string; googleAccountId?: string }
  dueTime: number | null
  endTime: number | null
  rruleString: string | null
  proposedStatus: TaskStatus
  canonicalRecurringId: string | null
  canonicalOriginalStart: number | null
  recurrenceCanonical: GoogleEventTaskPatchCanonical
  syncAt: number
  eventStartUnix?: number
}

export type GoogleEventTaskPatch = {
  title: string | undefined
  dueTime: number | undefined
  endTime: number | undefined
  recurrence: unknown
  status: TaskStatus
  googleEvent: Record<string, unknown>
}

export type GoogleEventTaskPatchResult = {
  patch: GoogleEventTaskPatch
  archiveCancelledSeries: boolean
}

/** Whether a cancelled Event is the series master (archive future occurrences) vs a single instance. */
export function isCancelledSeriesMaster(
  event: Pick<GoogleEventTaskPatchEvent, 'status' | 'recurrence' | 'recurringEventId'>,
  existingTask?: GoogleLinkedTaskShape | null,
): boolean {
  if (event.status !== 'cancelled') return false
  if (event.recurringEventId) return false
  if (size(event.recurrence) > 0) return true
  if (existingTask) {
    if (get(existingTask, 'googleEvent.isTheOriginalTask') === false) return false
    return !!(get(existingTask, 'recurrence.rrule') || size(get(existingTask, 'googleEvent.originalRecurrency')) > 0)
  }
  return true
}

export type GoogleEventRRuleInput = string[] | null | undefined

/** Strip `RRULE:` from a Google recurrence array; first entry if no RRULE prefix. */
export function extractRRule(recurrence: GoogleEventRRuleInput): string | null {
  if (!recurrence || size(recurrence) === 0) return null
  const rruleEntry = find(recurrence, (r) => r.toUpperCase().startsWith('RRULE:'))
  if (rruleEntry) {
    return rruleEntry.replace(/^RRULE:/i, '')
  }
  return head(recurrence) || null
}

export type GoogleEventRecurrenceCanonicalInput = {
  id: string
  recurringEventId?: string
  originalStartTime?: { date?: string; dateTime?: string }
}

/** Series / instance identity from a Google Event: seriesId, instance start, sourceEventId. */
export function buildRecurrenceCanonical(event: GoogleEventRecurrenceCanonicalInput): GoogleEventTaskPatchCanonical {
  return {
    seriesId: event.recurringEventId || (includes(event.id, '_') ? getOriginalEventId(event.id) : undefined),
    instanceStartTimeUnix: event.originalStartTime ? getEventTimeUnix(event.originalStartTime) : undefined,
    sourceEventId: event.id,
  }
}

export type GoogleEventStatusInput = {
  status?: string
  attendees?: GoogleEventStatusAttendee[]
}

/**
 * Event → Task status: cancelled / attendee declined → archived, past-due → completed, else active.
 * `now` is injected so the clock stays outside the mapping.
 */
export function getTaskStatusFromEvent(
  dueTime: number | null,
  event: GoogleEventStatusInput,
  userEmails: string[],
  now: number,
): TaskStatus {
  if (event.status === 'cancelled') {
    return TaskStatus.archived
  }
  if (dueTime && dueTime < now) {
    return TaskStatus.completed
  }
  if (event.status === 'confirmed' && event.attendees) {
    const me = find(event.attendees, (attendee) => includes(userEmails, get(attendee, 'email')))
    if (!me) return TaskStatus.active
    return get(me, 'responseStatus') === 'declined' ? TaskStatus.archived : TaskStatus.active
  }
  return TaskStatus.active
}

function preservedCompletedStatus(row: unknown, dueTime: number | null, proposedStatus: TaskStatus): TaskStatus {
  if (googleSyncTaskStatus(row) !== TaskStatus.completed) return proposedStatus
  const originalDueDate = get(row, 'googleEvent.originalDueDate')
  if (typeof originalDueDate === 'number' && dueTime && Math.abs(originalDueDate - dueTime) > COMPLETED_DUE_SHIFT_MS) {
    return TaskStatus.active
  }
  return TaskStatus.completed
}

function recurrencePatch(row: unknown, event: GoogleEventTaskPatchEvent, rruleString: string | null): unknown {
  if (!rruleString) return get(row, 'recurrence')
  const exceptionDates = get(row, 'recurrence.exceptionDates')
  return assign(
    {
      rrule: rruleString,
      exceptionOccurrences: defaultTo(get(row, 'recurrence.exceptionOccurrences'), []),
      timezone: get(event, 'start.timeZone') || get(row, 'recurrence.timezone') || 'UTC',
      endAt: get(row, 'recurrence.endAt'),
      isActive: googleSyncPreservedIsActive(row),
      rootTaskId: get(row, 'recurrence.rootTaskId') || get(row, '_id'),
      previousTaskId: get(row, 'recurrence.previousTaskId'),
    },
    size(exceptionDates) > 0 ? { exceptionDates } : {},
  )
}

function googleEventPatch(
  row: unknown,
  input: Pick<
    GoogleEventTaskPatchInput,
    | 'event'
    | 'googleCalendar'
    | 'canonicalRecurringId'
    | 'canonicalOriginalStart'
    | 'recurrenceCanonical'
    | 'syncAt'
    | 'eventStartUnix'
  >,
): Record<string, unknown> {
  const existing = defaultTo(get(row, 'googleEvent'), {}) as Record<string, unknown>
  const {
    event,
    googleCalendar,
    canonicalRecurringId,
    canonicalOriginalStart,
    recurrenceCanonical,
    syncAt,
    eventStartUnix,
  } = input
  return assign({}, existing, {
    googleCalendarId: googleCalendar._id || get(existing, 'googleCalendarId'),
    googleAccountId: googleCalendar.googleAccountId || get(existing, 'googleAccountId'),
    syncAt,
    originalDueDate: get(existing, 'originalDueDate') || eventStartUnix || undefined,
    originalRecurrency: get(existing, 'originalRecurrency') || event.recurrence || undefined,
    originalSummary: get(existing, 'originalSummary') || event.summary,
    isTheOriginalTask: get(existing, 'isTheOriginalTask') !== undefined ? get(existing, 'isTheOriginalTask') : true,
    recurringEventId: canonicalRecurringId || get(existing, 'recurringEventId') || undefined,
    originalStartTimeUnix: canonicalOriginalStart || get(existing, 'originalStartTimeUnix') || undefined,
    seriesId:
      recurrenceCanonical.seriesId ||
      get(existing, 'seriesId') ||
      canonicalRecurringId ||
      get(existing, 'recurringEventId') ||
      undefined,
    instanceStartTimeUnix:
      recurrenceCanonical.instanceStartTimeUnix ||
      get(existing, 'instanceStartTimeUnix') ||
      canonicalOriginalStart ||
      get(existing, 'originalStartTimeUnix') ||
      undefined,
    sourceEventId: recurrenceCanonical.sourceEventId || get(existing, 'sourceEventId') || event.id,
  })
}

export type GoogleEventTaskCreateEvent = {
  id: string
  summary?: string
  status?: string
  recurrence?: string[]
  recurringEventId?: string
  start?: { timeZone?: string }
}

export type GoogleEventTaskCreateCalendar = {
  _id?: string
  googleAccountId?: string
  calendarId?: string
  calendarName?: string
}

export type GoogleEventTaskCreateInput = {
  event: GoogleEventTaskCreateEvent
  googleCalendar: GoogleEventTaskCreateCalendar
  ownerId: string
  teamId: string
  dueTime: number | null
  endTime: number | null
  rruleString: string | null
  taskStatus: TaskStatus
  canonicalRecurringId: string | null
  canonicalOriginalStart: number | null
  recurrenceCanonical: GoogleEventTaskPatchCanonical
  syncAt: number
  eventStartUnix?: number
  now: number
}

export type GoogleEventTaskCreate = {
  title: string
  description: undefined
  status: TaskStatus
  priority: string
  ownerId: string
  teamId: string
  dueTime?: number
  endTime?: number
  googleEvent: Record<string, unknown>
  recurrence?: Record<string, unknown>
}

export type GoogleEventTaskCreateResult = {
  payload: GoogleEventTaskCreate
  archiveCancelledSeries: boolean
  skip: boolean
}

function googleEventCreate(
  input: Pick<
    GoogleEventTaskCreateInput,
    | 'event'
    | 'googleCalendar'
    | 'canonicalRecurringId'
    | 'canonicalOriginalStart'
    | 'recurrenceCanonical'
    | 'syncAt'
    | 'eventStartUnix'
  >,
): Record<string, unknown> {
  const {
    event,
    googleCalendar,
    canonicalRecurringId,
    canonicalOriginalStart,
    recurrenceCanonical,
    syncAt,
    eventStartUnix,
  } = input
  const resolvedSeriesId = recurrenceCanonical.seriesId || canonicalRecurringId
  const resolvedInstanceStart = recurrenceCanonical.instanceStartTimeUnix || canonicalOriginalStart
  return assign(
    {
      eventId: event.id,
      calendarId: googleCalendar.calendarId,
      calendarName: googleCalendar.calendarName,
      googleCalendarId: googleCalendar._id,
      googleAccountId: googleCalendar.googleAccountId,
      syncAt,
      originalSummary: event.summary,
      isTheOriginalTask: true,
      sourceEventId: recurrenceCanonical.sourceEventId,
    },
    omitBy(
      {
        originalDueDate: eventStartUnix,
        originalRecurrency: event.recurrence,
        recurringEventId: canonicalRecurringId || undefined,
        originalStartTimeUnix: canonicalOriginalStart,
        seriesId: resolvedSeriesId,
        instanceStartTimeUnix: resolvedInstanceStart,
      },
      isNil,
    ),
  )
}

function recurrenceCreate(
  event: GoogleEventTaskCreateEvent,
  rruleString: string | null,
): Record<string, unknown> | undefined {
  if (!rruleString) return undefined
  return {
    rrule: rruleString,
    exceptionOccurrences: [],
    timezone: get(event, 'start.timeZone') || 'UTC',
    isActive: true,
  }
}

/** Google Event → Task create payload: title, googleEvent blob, Recurrence on, cancelled-series skip. */
export function buildGoogleEventTaskCreate(input: GoogleEventTaskCreateInput): GoogleEventTaskCreateResult {
  const { event, ownerId, teamId, dueTime, endTime, rruleString, taskStatus, now } = input
  return {
    payload: omitBy(
      assign(
        {
          title: defaultTo(event.summary, ''),
          description: undefined,
          status: taskStatus,
          priority: 'Neutral',
          ownerId,
          teamId,
          googleEvent: googleEventCreate(input),
        },
        dueTime != null ? { dueTime } : {},
        endTime != null ? { endTime } : {},
        rruleString ? { recurrence: recurrenceCreate(event, rruleString) } : {},
      ),
      (_value, key) => key !== 'description' && isNil(_value),
    ) as GoogleEventTaskCreate,
    archiveCancelledSeries: isCancelledSeriesMaster(event),
    skip: taskStatus !== TaskStatus.active && !(dueTime && dueTime > now),
  }
}

/** Google Event → Task field patch: title, due/end, Recurrence, googleEvent merge, completed-status preserve. */
export function buildGoogleEventTaskPatch(input: GoogleEventTaskPatchInput): GoogleEventTaskPatchResult {
  const { event, correspondingTask, dueTime, endTime, rruleString, proposedStatus } = input
  return {
    patch: {
      title: event.summary,
      dueTime: dueTime ?? undefined,
      endTime: endTime ?? undefined,
      recurrence: recurrencePatch(correspondingTask, event, rruleString),
      status: preservedCompletedStatus(correspondingTask, dueTime, proposedStatus),
      googleEvent: googleEventPatch(correspondingTask, input),
    },
    archiveCancelledSeries: isCancelledSeriesMaster(event, correspondingTask as GoogleLinkedTaskShape),
  }
}
