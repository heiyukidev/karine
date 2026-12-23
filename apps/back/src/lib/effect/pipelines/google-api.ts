import { Effect } from 'effect'
import { map as lodashMap, sortBy } from 'lodash'
import { GoogleCalendarApi } from '../services/GoogleCalendarApi'
import { GoogleAuthService } from '../services/GoogleAuthService'
import { ConvexLookupError, GoogleNotFoundError } from '../errors'
import { withGoogleRetry } from '../policies'
import { getEventTimeUnix } from '../utils/time'
import { convexGoogleCalendars, type ConvexGoogleAccount, type ConvexGoogleCalendar } from '../../../modules/convex'
import { type GoogleEvent } from '../../../modules/google-sync-domain'
import logger from '../../../modules/logger'

export const MAX_GOOGLE_CALENDAR_EVENTS = 10

export const getEventsE = (
  googleAccount: ConvexGoogleAccount,
  googleCalendar: ConvexGoogleCalendar,
  syncToken: string,
  pageToken?: string,
) =>
  Effect.gen(function* () {
    const auth = yield* GoogleAuthService
    const api = yield* GoogleCalendarApi
    const accessToken = yield* auth.getAccessToken(googleAccount.refresh_token)

    logger.debug('Fetching events from google', {
      calendarId: googleCalendar.calendarId,
      syncToken,
      pageToken,
    })

    const raw = yield* withGoogleRetry(
      api.getEvents({
        accessToken,
        calendarId: googleCalendar.calendarId,
        syncToken: syncToken || undefined,
        pageToken,
        maxResults: MAX_GOOGLE_CALENDAR_EVENTS,
      }),
    )

    logger.debug('Received events', {
      events: raw.events.length,
      nextSyncToken: raw.nextSyncToken,
      nextPageToken: raw.nextPageToken,
    })

    const events = sortBy(
      lodashMap(raw.events, (e: GoogleEvent): GoogleEvent => {
        if (e.start && e.end) {
          e.startUnix = getEventTimeUnix(e.start)
          e.endUnix = getEventTimeUnix(e.end)
        }
        return e
      }),
      'startUnix',
    )

    return {
      events,
      nextSyncToken: raw.nextSyncToken,
      nextPageToken: raw.nextPageToken,
    }
  }).pipe(
    Effect.catchTag('GoogleGoneError', () =>
      Effect.gen(function* () {
        logger.info('Sync token expired, clearing token for re-priming on next sync', {
          calendarId: googleCalendar.calendarId,
          oldSyncToken: syncToken,
        })
        yield* Effect.tryPromise({
          try: () =>
            convexGoogleCalendars.update({
              id: googleCalendar._id,
              syncToken: '',
            }),
          catch: (err) =>
            new ConvexLookupError({
              operation: 'clearSyncTokenOn410',
              entityId: googleCalendar._id,
              message: String(err),
            }),
        })
        return {
          events: [] as GoogleEvent[],
          nextSyncToken: undefined as string | undefined,
          nextPageToken: undefined as string | undefined,
        }
      }),
    ),
  )

export const getEventByIdE = (eventId: string, calendarId: string, googleAccount: ConvexGoogleAccount) =>
  Effect.gen(function* () {
    const auth = yield* GoogleAuthService
    const api = yield* GoogleCalendarApi
    const accessToken = yield* auth.getAccessToken(googleAccount.refresh_token)

    const event = yield* api
      .getEventById({
        accessToken,
        calendarId,
        eventId,
      })
      .pipe(
        Effect.catchTag('GoogleGoneError', () =>
          Effect.succeed({
            id: eventId,
            status: 'cancelled',
          }),
        ),
        Effect.catchTag('GoogleNotFoundError', (_err: GoogleNotFoundError) =>
          Effect.sync(() => {
            logger.warn('Google event not found (404) — skipping sync to avoid false archive', {
              eventId,
              calendarId,
            })
            return null
          }),
        ),
      )

    return event
  })

export const primeSyncTokenE = (googleAccount: ConvexGoogleAccount, googleCalendar: ConvexGoogleCalendar) =>
  Effect.gen(function* () {
    let pageToken: string | undefined
    let finalSyncToken: string | undefined

    do {
      const result = yield* getEventsE(googleAccount, googleCalendar, '', pageToken)
      if (result.nextSyncToken) {
        finalSyncToken = result.nextSyncToken
      }
      pageToken = result.nextPageToken
    } while (pageToken)

    if (finalSyncToken) {
      yield* Effect.tryPromise({
        try: () =>
          convexGoogleCalendars.update({
            id: googleCalendar._id,
            syncToken: finalSyncToken,
          }),
        catch: (err) =>
          new ConvexLookupError({
            operation: 'primeSyncToken',
            entityId: googleCalendar._id,
            message: String(err),
          }),
      })
      logger.info('Primed sync token without importing historical events', {
        calendarId: googleCalendar.calendarId,
        newSyncToken: finalSyncToken.substring(0, 20) + '...',
      })
    } else {
      logger.debug('No sync token returned during prime (calendar may be empty)', {
        calendarId: googleCalendar.calendarId,
      })
    }
  })
