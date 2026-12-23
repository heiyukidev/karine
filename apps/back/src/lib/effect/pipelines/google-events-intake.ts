import { Effect } from 'effect'
import { get } from 'lodash'
import logger from '../../../modules/logger'
import { ConvexLookupError, ValidationError } from '../errors'
import { getEventByIdE } from './google-api'
import { syncWithDBE } from './google-sync-db'
import {
  toSyncUser,
  getGoogleAccountFromCalendarE,
  getGoogleCalendarAndAccountByWebhookResourceIdE,
  syncEventsWithGoogleEventE,
} from './google-sync-events'
import { QStashService } from '../services/QStashService'
import { convexUsers, convexGoogleCalendars, type ConvexGoogleCalendar, type ConvexUser } from '../../../modules/convex'
import { captureDomainEvent } from '../../../modules/posthog'
import { verifyQstashSignatureE } from './google-events-ingress'

const loadConvexUserE = (userId: string) =>
  Effect.tryPromise({
    try: () => convexUsers.getById(userId),
    catch: (err) =>
      new ConvexLookupError({
        operation: 'users.getById',
        entityId: userId,
        message: String(get(err, 'message', err)),
      }),
  }).pipe(
    Effect.filterOrFail(
      (user): user is ConvexUser => user != null,
      () =>
        new ConvexLookupError({
          operation: 'users.getById',
          entityId: userId,
          message: `Convex user not found: ${userId}`,
        }),
    ),
  )

const loadGoogleCalendarByIdE = (googleCalendarId: string) =>
  Effect.tryPromise({
    try: () => convexGoogleCalendars.getById(googleCalendarId),
    catch: (err) =>
      new ConvexLookupError({
        operation: 'googleCalendars.getById',
        entityId: googleCalendarId,
        message: String(get(err, 'message', err)),
      }),
  })

const loadGoogleCalendarByUserAndCalendarIdE = (userId: string, calendarId: string) =>
  Effect.tryPromise({
    try: () =>
      convexGoogleCalendars.findByUserAndCalendarId({
        userId,
        calendarId,
      }),
    catch: (err) =>
      new ConvexLookupError({
        operation: 'googleCalendars.findByUserAndCalendarId',
        entityId: calendarId,
        message: String(get(err, 'message', err)),
      }),
  })

export const webhookCalendarSyncE = (
  calendarIdParam: string,
  resourceState: string | undefined,
  webhookResourceId: string | undefined,
  webhookChannelId: string | undefined,
) =>
  Effect.gen(function* () {
    const calendarId = decodeURIComponent(calendarIdParam)

    logger.debug(`Received webhook callback for calendar ${calendarId} with state ${resourceState}`)

    if (!webhookResourceId || !webhookChannelId) {
      logger.warn('Google webhook missing required headers, ignoring', {
        calendarId,
        webhookResourceId,
        webhookChannelId,
      })
      return
    }

    const googleCalendar = yield* Effect.tryPromise({
      try: () =>
        convexGoogleCalendars.findByWebhookIds({
          webhookResourceId,
          webhookChannelId,
        }),
      catch: (err) =>
        new ConvexLookupError({
          operation: 'googleCalendars.findByWebhookIds',
          entityId: webhookResourceId,
          message: String(get(err, 'message', err)),
        }),
    })

    if (!googleCalendar) {
      logger.warn('No matching Google calendar subscription found', {
        calendarId,
        webhookResourceId,
        webhookChannelId,
      })
      return
    }

    if (googleCalendar.isSyncActive === false) {
      logger.debug('Ignoring webhook callback for disabled calendar', {
        calendarId: googleCalendar.calendarId,
        userId: googleCalendar.userId,
      })
      return
    }

    logger.debug('Found google calendar', {
      calendarId: googleCalendar.calendarId,
      _id: googleCalendar._id,
    })

    const convexUser = yield* loadConvexUserE(googleCalendar.userId)

    logger.debug('Found user', { _id: convexUser._id, email: convexUser.email })

    captureDomainEvent(convexUser._id, 'google_calendar_webhook_received', {
      resource_state: resourceState ?? 'unknown',
      sync_active: googleCalendar.isSyncActive ? 1 : 0,
    })

    if (resourceState === 'exists') {
      const qstash = yield* QStashService
      yield* qstash.publishSyncWithNextToken({
        webhookResourceId: googleCalendar.webhookResourceId || '',
        userId: convexUser._id,
        nextSyncToken: googleCalendar.syncToken ?? '',
      })
    } else {
      logger.debug('Ignoring webhook callback', {
        resourceState,
        userId: convexUser._id,
      })
    }
  })

export const qstashEventSyncE = (
  body: {
    eventId: string
    calendarId?: string
    userId: string
    googleCalendarId?: string
  },
  hop: { signature?: string; body: string },
) =>
  Effect.gen(function* () {
    yield* verifyQstashSignatureE(hop.signature, hop.body)
    const { eventId, calendarId, userId, googleCalendarId } = body
    logger.debug('Received qstash sync event request', {
      eventId,
      calendarId,
      userId,
      googleCalendarId,
    })

    if (!calendarId && !googleCalendarId) {
      logger.error('Missing calendarId and googleCalendarId in qstash event sync payload', { userId })
      return yield* Effect.fail(
        new ValidationError({
          message: 'Missing calendarId and googleCalendarId',
          field: 'calendarId',
        }),
      )
    }

    const convexUser = yield* loadConvexUserE(userId)

    let foundGoogleCalendar: ConvexGoogleCalendar | null = googleCalendarId
      ? yield* loadGoogleCalendarByIdE(googleCalendarId)
      : null

    if (foundGoogleCalendar) {
      if (get(foundGoogleCalendar, 'userId') !== get(convexUser, '_id')) {
        logger.error('Calendar ownership mismatch in qstash event sync', {
          userId,
          googleCalendarId,
          calendarUserId: get(foundGoogleCalendar, 'userId'),
        })
        return yield* Effect.fail(
          new ConvexLookupError({
            operation: 'googleCalendars.getById',
            entityId: googleCalendarId,
            message: 'userId does not match calendar owner',
          }),
        )
      }
    }

    if (!foundGoogleCalendar && calendarId) {
      foundGoogleCalendar = yield* loadGoogleCalendarByUserAndCalendarIdE(convexUser._id, calendarId)
    }

    if (!foundGoogleCalendar) {
      logger.error('Google calendar not found', {
        userId,
        calendarId,
        googleCalendarId,
      })
      return yield* Effect.fail(
        new ConvexLookupError({
          operation: googleCalendarId ? 'googleCalendars.getById' : 'googleCalendars.findByUserAndCalendarId',
          entityId: googleCalendarId ?? calendarId,
          message: 'Google calendar not found',
        }),
      )
    }

    if (foundGoogleCalendar.isSyncActive === false) {
      logger.debug('Skipping qstash event sync for disabled calendar', {
        userId,
        calendarId: foundGoogleCalendar.calendarId,
      })
      return
    }

    const syncUser = toSyncUser(convexUser)
    logger.debug('Found user', { _id: syncUser._id, email: syncUser.email })

    const googleAccount = yield* getGoogleAccountFromCalendarE(syncUser.id, foundGoogleCalendar)
    const event = yield* getEventByIdE(eventId, foundGoogleCalendar.calendarId, googleAccount)

    logger.debug('Found event ' + (event ? JSON.stringify(event) : 'not found'))
    if (!event) {
      logger.warn('Google Event not found, skipping', {
        eventId,
        calendarId: foundGoogleCalendar.calendarId,
        userId,
      })
      return
    }

    yield* syncWithDBE(event, foundGoogleCalendar, syncUser)
  })

export const qstashEventsBulkE = (
  body: {
    webhookResourceId: string
    userId: string
    nextSyncToken: string
    nextPageToken?: string
  },
  hop: { signature?: string; body: string },
) =>
  Effect.gen(function* () {
    yield* verifyQstashSignatureE(hop.signature, hop.body)
    const { webhookResourceId, userId, nextSyncToken, nextPageToken } = body
    logger.debug('Received qstash event request', {
      webhookResourceId,
      userId,
      nextSyncToken,
      nextPageToken,
    })

    const convexUser = yield* loadConvexUserE(userId)

    logger.debug('Found user', { _id: convexUser._id, email: convexUser.email })

    const result = yield* getGoogleCalendarAndAccountByWebhookResourceIdE(convexUser._id, webhookResourceId, undefined)

    if (!result) {
      logger.error('Google calendar or account not found', {
        webhookResourceId,
      })
      return yield* Effect.fail(
        new ConvexLookupError({
          operation: 'findByAccountIdsAndWebhookResourceId',
          entityId: webhookResourceId,
          message: `Google calendar not found for webhook: ${webhookResourceId}`,
        }),
      )
    }

    const { googleCalendar, googleAccount } = result
    if (googleCalendar.isSyncActive === false) {
      logger.debug('Skipping qstash sync for disabled calendar', {
        userId,
        calendarId: googleCalendar.calendarId,
        webhookResourceId,
      })
      return
    }
    logger.debug('Found google calendar', {
      calendarId: googleCalendar.calendarId,
      _id: googleCalendar._id,
    })
    logger.debug('Found google account', {
      _id: googleAccount._id,
      userId: googleAccount.userId,
      accountEmail: googleAccount.accountEmail,
    })

    const syncUser = toSyncUser(convexUser)

    yield* syncEventsWithGoogleEventE(syncUser, googleAccount, googleCalendar, nextSyncToken, nextPageToken)
  })
