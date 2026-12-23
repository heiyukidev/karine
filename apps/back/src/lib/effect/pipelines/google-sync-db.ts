import { Effect } from 'effect'
import { DateTime } from 'luxon'
import { get, includes } from 'lodash'
import { TaskStatus } from '@karine/types'
import { GoogleCalendarApi } from '../services/GoogleCalendarApi'
import { GoogleAuthService } from '../services/GoogleAuthService'
import { ConvexLookupError } from '../errors'
import {
  convexTasks,
  type ConvexGoogleAccount,
  type ConvexGoogleCalendar,
  type ConvexTask,
} from '../../../modules/convex'
import {
  buildGoogleEventTaskCreate,
  buildGoogleEventTaskPatch,
  buildRecurrenceCanonical,
  extractRRule,
  getTaskStatusFromEvent,
  googleSyncTaskStatus,
  type GoogleEvent,
  type GoogleEventTaskPatchCanonical,
} from '../../../modules/google-sync-domain'
import { getEventTimeUnix } from '../utils/time'
import {
  type SyncUser,
  resolveConvexUserIdE,
  getUserClerkEmailsE,
  archiveFutureRecurringTasksE,
  getTargetTeamForCalendarE,
  getGoogleAccountFromCalendarE,
} from './google-sync-events'
import logger from '../../../modules/logger'

type RecurrenceCanonical = GoogleEventTaskPatchCanonical

const resolveUserAndEmailsE = (user: SyncUser) =>
  Effect.gen(function* () {
    const convexUserId = yield* resolveConvexUserIdE(user)
    const userEmails = yield* getUserClerkEmailsE(user)
    return { convexUserId, userEmails }
  })

const lookupExistingTaskE = (
  event: GoogleEvent,
  convexUserId: string,
  recurrenceCanonical: RecurrenceCanonical,
  canonicalRecurringId: string | null,
  canonicalOriginalStart: number | null,
) =>
  Effect.gen(function* () {
    const lookupResult = yield* Effect.tryPromise({
      try: () =>
        convexTasks.findByGoogleEventStatus({
          ownerId: convexUserId,
          eventId: event.id,
          seriesId: recurrenceCanonical.seriesId,
          instanceStartTimeUnix: recurrenceCanonical.instanceStartTimeUnix,
          sourceEventId: recurrenceCanonical.sourceEventId,
          recurringEventId: canonicalRecurringId ?? undefined,
          originalStartTimeUnix: canonicalOriginalStart ?? undefined,
          eventStartTimeUnix: event.start ? getEventTimeUnix(event.start) : undefined,
        }),
      catch: (err) =>
        new ConvexLookupError({
          operation: 'findByGoogleEventStatus',
          entityId: event.id,
          message: String(err),
        }),
    })

    if (lookupResult.status === 'unavailable') {
      logger.error('Convex findByGoogleEvent unavailable — aborting sync to prevent duplicates', {
        eventId: event.id,
        ownerId: convexUserId,
      })
      return yield* Effect.fail(
        new ConvexLookupError({
          operation: 'findByGoogleEventStatus',
          entityId: event.id,
          message: 'Convex findByGoogleEvent unavailable',
        }),
      )
    }

    const correspondingTask = lookupResult.status === 'ok' ? lookupResult.data.task : null
    const matchStrategy = lookupResult.status === 'ok' ? lookupResult.data.strategy : 'none'

    logger.debug('Task matching result (Convex)', {
      eventId: event.id,
      matchStrategy,
      taskId: correspondingTask?._id ?? null,
    })

    return {
      correspondingTask,
      matchStrategy,
    }
  })

const resolveNextDueTimeE = (
  event: GoogleEvent,
  googleCalendar: ConvexGoogleCalendar,
  user: SyncUser,
  dueTime: number | null,
  endTime: number | null,
  rruleString: string | null,
) =>
  Effect.gen(function* () {
    if (!(rruleString && dueTime && dueTime <= DateTime.now().toMillis())) {
      return { dueTime, endTime }
    }

    const googleAccountResult = yield* getGoogleAccountFromCalendarE(user.id, googleCalendar).pipe(
      Effect.catchTag('ConvexLookupError', () => {
        logger.error('Google account not found for recurrence calculation', {
          userId: user._id,
          eventId: event.id,
        })
        return Effect.succeed(null as ConvexGoogleAccount | null)
      }),
    )

    if (!googleAccountResult) {
      return null
    }

    const auth = yield* GoogleAuthService
    const accessToken = yield* auth.getAccessToken(googleAccountResult.refresh_token)

    const afterDate = DateTime.now()
    const api = yield* GoogleCalendarApi

    const instances = yield* api
      .getInstances({
        accessToken,
        calendarId: googleCalendar.calendarId,
        eventId: event.id,
        timeMin: afterDate.toISO()!,
        timeMax: afterDate.plus({ years: 1 }).toISO()!,
        maxResults: 1,
      })
      .pipe(
        Effect.catch((err) =>
          Effect.sync(() => {
            logger.error('Google Calendar API error when fetching next occurrence', {
              eventId: event.id,
              calendarId: googleCalendar.calendarId,
              error: String(err),
            })
            return [] as GoogleEvent[]
          }),
        ),
      )

    const nextInstance = instances[0]
    const nextStartRaw = get(nextInstance, 'start')
    if (nextInstance && nextStartRaw) {
      const nextStart = getEventTimeUnix(nextStartRaw)
      const nextOccurrence = DateTime.fromMillis(nextStart)
      const duration = endTime && dueTime ? endTime - dueTime : 0
      logger.debug('Found next occurrence via Google Calendar API', {
        eventId: event.id,
        nextStart: new Date(nextStart).toISOString(),
      })
      return {
        dueTime: nextOccurrence.toMillis(),
        endTime: duration > 0 ? nextOccurrence.toMillis() + duration : null,
      }
    }

    logger.warn('Could not find next occurrence for recurring event, skipping', {
      eventId: event.id,
      rrule: rruleString,
    })
    return null
  })

const handleNewTaskE = (
  event: GoogleEvent,
  googleCalendar: ConvexGoogleCalendar,
  convexUserId: string,
  userEmails: string[],
  dueTime: number | null,
  endTime: number | null,
  rruleString: string | null,
  canonicalRecurringId: string | null,
  canonicalOriginalStart: number | null,
  recurrenceCanonical: RecurrenceCanonical,
) =>
  Effect.gen(function* () {
    const team = yield* getTargetTeamForCalendarE(convexUserId, googleCalendar, [convexUserId])

    const now = DateTime.now().toMillis()
    const taskStatus = getTaskStatusFromEvent(dueTime, event, userEmails, now)
    const { payload, archiveCancelledSeries, skip } = buildGoogleEventTaskCreate({
      event,
      googleCalendar,
      ownerId: convexUserId,
      teamId: team._id,
      dueTime,
      endTime,
      rruleString,
      taskStatus,
      canonicalRecurringId,
      canonicalOriginalStart,
      recurrenceCanonical,
      syncAt: now,
      eventStartUnix: event.start ? getEventTimeUnix(event.start) : undefined,
      now,
    })

    if (archiveCancelledSeries) {
      yield* archiveFutureRecurringTasksE(event.id, convexUserId)
    }

    if (skip) {
      return null
    }

    const created = yield* Effect.tryPromise({
      try: () => convexTasks.createAdmin(payload),
      catch: (err) =>
        new ConvexLookupError({
          operation: 'tasks.createAdmin',
          entityId: event.id,
          message: String(err),
        }),
    })

    if (!created) {
      logger.error('Failed to create task in Convex', { eventId: event.id })
      return yield* Effect.fail(
        new ConvexLookupError({
          operation: 'tasks.createAdmin',
          entityId: event.id,
          message: 'Failed to create task in Convex',
        }),
      )
    }

    if (created.recurrence?.rrule && !created.recurrence.rootTaskId) {
      yield* Effect.tryPromise({
        try: () =>
          convexTasks.updateAdmin({
            taskId: created._id,
            patch: {
              recurrence: {
                ...created.recurrence,
                rootTaskId: created._id,
                previousTaskId: undefined,
              },
            },
          }),
        catch: (err) =>
          new ConvexLookupError({
            operation: 'tasks.updateAdmin',
            entityId: created._id,
            message: String(err),
          }),
      })
    }

    logger.info('Created task via Convex for Google event', {
      taskId: created._id,
      eventId: event.id,
      title: created.title,
    })

    return created
  })

const handleExistingTaskE = (
  event: GoogleEvent,
  googleCalendar: ConvexGoogleCalendar,
  correspondingTask: ConvexTask,
  convexUserId: string,
  userEmails: string[],
  dueTime: number | null,
  endTime: number | null,
  rruleString: string | null,
  canonicalRecurringId: string | null,
  canonicalOriginalStart: number | null,
  recurrenceCanonical: RecurrenceCanonical,
) =>
  Effect.gen(function* () {
    const ownerNeedsRepair = correspondingTask.ownerId !== convexUserId
    const existingStatus = googleSyncTaskStatus(correspondingTask)

    if (includes([TaskStatus.completed, TaskStatus.archived, TaskStatus.deleted], existingStatus)) {
      if (ownerNeedsRepair) {
        const repaired = yield* Effect.tryPromise({
          try: () =>
            convexTasks.updateAdmin({
              taskId: correspondingTask._id,
              patch: { ownerId: convexUserId },
            }),
          catch: (err) =>
            new ConvexLookupError({
              operation: 'tasks.updateAdmin',
              entityId: correspondingTask._id,
              message: String(err),
            }),
        })
        if (!repaired) {
          logger.warn('Owner repair failed for terminal task', {
            taskId: correspondingTask._id,
            eventId: event.id,
          })
          return yield* Effect.fail(
            new ConvexLookupError({
              operation: 'tasks.updateAdmin',
              entityId: correspondingTask._id,
              message: 'Owner repair failed for terminal task',
            }),
          )
        }
        return repaired
      }
      return correspondingTask
    }

    const { patch: mappedPatch, archiveCancelledSeries } = buildGoogleEventTaskPatch({
      event,
      correspondingTask,
      googleCalendar,
      dueTime,
      endTime,
      rruleString,
      proposedStatus: getTaskStatusFromEvent(dueTime, event, userEmails, DateTime.now().toMillis()),
      canonicalRecurringId,
      canonicalOriginalStart,
      recurrenceCanonical,
      syncAt: DateTime.now().toMillis(),
      eventStartUnix: event.start ? getEventTimeUnix(event.start) : undefined,
    })

    if (archiveCancelledSeries) {
      yield* archiveFutureRecurringTasksE(event.id, convexUserId)
    }

    const ownerRepair = ownerNeedsRepair ? { ownerId: convexUserId } : {}

    const patch: Record<string, unknown> = {
      ...ownerRepair,
      ...mappedPatch,
    }

    const updated = yield* Effect.tryPromise({
      try: () =>
        convexTasks.updateAdmin({
          taskId: correspondingTask._id,
          patch,
          cascadeStatus: true,
          cascadeTeamId: false,
        }),
      catch: (err) =>
        new ConvexLookupError({
          operation: 'tasks.updateAdmin',
          entityId: correspondingTask._id,
          message: String(err),
        }),
    })

    if (!updated) {
      logger.error('Failed to update task in Convex', { eventId: event.id })
      return yield* Effect.fail(
        new ConvexLookupError({
          operation: 'tasks.updateAdmin',
          entityId: correspondingTask._id,
          message: 'Failed to update task in Convex',
        }),
      )
    }

    logger.debug('Updated task via Convex', {
      taskId: correspondingTask._id,
      eventId: event.id,
    })

    return updated
  })

export const syncWithDBE = (event: GoogleEvent, googleCalendar: ConvexGoogleCalendar, user: SyncUser) =>
  Effect.gen(function* () {
    const { convexUserId, userEmails } = yield* resolveUserAndEmailsE(user)

    const canonicalRecurringId = event.recurringEventId || null
    const canonicalOriginalStart = event.originalStartTime ? getEventTimeUnix(event.originalStartTime) : null
    const recurrenceCanonical = buildRecurrenceCanonical(event)

    const { correspondingTask } = yield* lookupExistingTaskE(
      event,
      convexUserId,
      recurrenceCanonical,
      canonicalRecurringId,
      canonicalOriginalStart,
    )

    let dueTime = event.start ? getEventTimeUnix(event.start) : null
    let endTime = event.end ? getEventTimeUnix(event.end) : null

    const rruleString = extractRRule(event.recurrence)

    const resolvedTimes = yield* resolveNextDueTimeE(event, googleCalendar, user, dueTime, endTime, rruleString)

    if (!resolvedTimes) {
      return null
    }

    dueTime = resolvedTimes.dueTime
    endTime = resolvedTimes.endTime

    if (!correspondingTask) {
      return yield* handleNewTaskE(
        event,
        googleCalendar,
        convexUserId,
        userEmails,
        dueTime,
        endTime,
        rruleString,
        canonicalRecurringId,
        canonicalOriginalStart,
        recurrenceCanonical,
      )
    }

    return yield* handleExistingTaskE(
      event,
      googleCalendar,
      correspondingTask,
      convexUserId,
      userEmails,
      dueTime,
      endTime,
      rruleString,
      canonicalRecurringId,
      canonicalOriginalStart,
      recurrenceCanonical,
    )
  })
