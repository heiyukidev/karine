import { Effect, HashMap, Option, Ref, Semaphore } from 'effect'
import { get, includes, map, size, toLower } from 'lodash'
import { v4 as uuid } from 'uuid'
import { GoogleCalendarApi } from '../services/GoogleCalendarApi'
import { GoogleAuthService } from '../services/GoogleAuthService'
import { ConvexLookupError, GoogleApiError, GoogleAuthError } from '../errors'
import { withGoogleRetry } from '../policies'
import { type SyncUser, getInboxTeamForUserE, syncEventsWithGoogleEventE } from './google-sync-events'
import {
  convexGoogleAccounts,
  convexGoogleCalendars,
  type ConvexGoogleAccount,
  type ConvexGoogleCalendar,
  type ConvexTeam,
} from '../../../modules/convex'
import { GoogleCalendarType } from '../../../entities/Calendar/GoogleAccount/GoogleCalendarType'
import { __google_redirect_url__, EXCLUDED_GOOGLE_CALENDARS } from '../../../constants'
import logger from '../../../modules/logger'

const calendarSemaphores = Ref.makeUnsafe(HashMap.empty<string, Semaphore.Semaphore>())

const semaphoreForCalendarE = (calendarId: string) =>
  Effect.gen(function* () {
    const current = yield* Ref.get(calendarSemaphores)
    const existing = HashMap.get(current, calendarId)
    if (Option.isSome(existing)) {
      return existing.value
    }
    const created = yield* Semaphore.make(1)
    return yield* Ref.modify(calendarSemaphores, (semaphores) => {
      const raced = HashMap.get(semaphores, calendarId)
      if (Option.isSome(raced)) {
        return [raced.value, semaphores] as const
      }
      return [created, HashMap.set(semaphores, calendarId, created)] as const
    })
  })

const withCalendarLockE = <A, E, R>(calendarId: string, effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.flatMap(semaphoreForCalendarE(calendarId), (semaphore) => semaphore.withPermits(1)(effect))

const isWebhookExpired = (googleCalendar: ConvexGoogleCalendar): boolean => {
  if (!googleCalendar.webhookExpiration) return true
  const expirationTime = parseInt(googleCalendar.webhookExpiration.toString())
  return expirationTime <= Date.now() + 60 * 60 * 1000
}

const isPushNotSupportedForWatch = (e: GoogleApiError): boolean => {
  if (e.status !== 400) return false
  const msg = toLower(e.message)
  return includes(msg, 'push notifications are not supported') || includes(msg, 'pushnotsupportedforrequestedresource')
}

const shouldMarkCalendarInactive = (error: unknown): boolean => {
  if (get(error, '_tag') === 'GoogleApiError') {
    const status = get(error, 'status')
    return status === 401 || status === 403
  }
  return false
}

const clearWebhookFieldsE = (calendarConvexId: string) =>
  Effect.tryPromise({
    try: () =>
      convexGoogleCalendars.update({
        id: calendarConvexId,
        webhookChannelId: '',
        webhookResourceId: '',
        webhookExpiration: '',
      }),
    catch: (err) =>
      new ConvexLookupError({
        operation: 'googleCalendars.update.clearWebhook',
        entityId: calendarConvexId,
        message: String(get(err, 'message', err)),
      }),
  }).pipe(
    Effect.catch((err) =>
      Effect.sync(() =>
        logger.warn('Failed to clear webhook fields', {
          calendarConvexId,
          message: get(err, 'message', String(err)),
        }),
      ),
    ),
    Effect.asVoid,
  )

const markWebhookUnsupportedE = (calendarConvexId: string) =>
  Effect.tryPromise({
    try: () =>
      convexGoogleCalendars.update({
        id: calendarConvexId,
        isWebhookSupported: false,
      }),
    catch: (err) =>
      new ConvexLookupError({
        operation: 'googleCalendars.update.markWebhookUnsupported',
        entityId: calendarConvexId,
        message: String(get(err, 'message', err)),
      }),
  }).pipe(
    Effect.catch((err) =>
      Effect.sync(() =>
        logger.warn('Failed to mark webhook unsupported', {
          calendarConvexId,
          message: get(err, 'message', String(err)),
        }),
      ),
    ),
    Effect.asVoid,
  )

const getUserCalendarsE = (
  googleAccount: ConvexGoogleAccount,
): Effect.Effect<GoogleCalendarType[], GoogleApiError | GoogleAuthError, GoogleCalendarApi | GoogleAuthService> =>
  Effect.gen(function* () {
    const auth = yield* GoogleAuthService
    const calendarApi = yield* GoogleCalendarApi
    const token = yield* auth.getAccessToken(googleAccount.refresh_token)
    return yield* calendarApi.listCalendars({ accessToken: token })
  })

const addChildCalendarsE = (
  googleAccount: ConvexGoogleAccount,
  user: SyncUser,
): Effect.Effect<void, GoogleApiError | GoogleAuthError | ConvexLookupError, GoogleCalendarApi | GoogleAuthService> =>
  Effect.gen(function* () {
    const childCalendars = yield* getUserCalendarsE(googleAccount)

    const inboxTeam = yield* getInboxTeamForUserE(user.id).pipe(
      Effect.catch((err) =>
        Effect.sync(() => {
          logger.warn('Inbox team not found while creating Google calendars', {
            userId: user._id,
            googleAccountId: googleAccount._id,
            error: get(err, 'message', String(err)),
          })
          return null as ConvexTeam | null
        }),
      ),
    )

    yield* Effect.forEach(childCalendars, (childCalendar) =>
      Effect.gen(function* () {
        logger.debug('Processing child calendar', childCalendar)

        const foundChildCalendar = yield* Effect.tryPromise({
          try: () =>
            convexGoogleCalendars.findByAccountIdsAndCalendarId({
              googleAccountIds: [googleAccount._id],
              calendarId: childCalendar.id,
            }),
          catch: (err) =>
            new ConvexLookupError({
              operation: 'googleCalendars.findByAccountIdsAndCalendarId',
              entityId: childCalendar.id,
              message: String(get(err, 'message', err)),
            }),
        })

        if (childCalendar.accessRole === 'freeBusyReader') {
          return
        }

        if (foundChildCalendar) {
          logger.debug('Skipping child calendar')
          return
        }

        const isExcluded = includes(EXCLUDED_GOOGLE_CALENDARS, childCalendar.id)
        if (isExcluded) {
          logger.debug('Calendar is in excluded list, setting isSyncActive to false', {
            calendarId: childCalendar.id,
            calendarName: childCalendar.summary,
          })
        }

        const upsertResult = yield* Effect.tryPromise({
          try: () =>
            convexGoogleCalendars.upsert({
              userId: googleAccount.userId,
              googleAccountId: googleAccount._id,
              calendarName: childCalendar.summary,
              targetTeamId: inboxTeam?._id,
              syncToken: '',
              calendarId: childCalendar.id,
              webhookResourceId: '',
              webhookChannelId: '',
              webhookExpiration: '',
              isSyncActive: !isExcluded,
            }),
          catch: (err) =>
            new ConvexLookupError({
              operation: 'googleCalendars.upsert',
              entityId: childCalendar.id,
              message: String(get(err, 'message', err)),
            }),
        })

        if (!upsertResult) {
          logger.error('Failed to persist child calendar', {
            userId: googleAccount.userId,
            googleAccountId: googleAccount._id,
            calendarId: childCalendar.id,
            calendarName: childCalendar.summary,
          })
          yield* Effect.fail(
            new ConvexLookupError({
              operation: 'googleCalendars.upsert',
              entityId: childCalendar.id,
              message: `Failed to persist child calendar ${childCalendar.id}`,
            }),
          )
        }
      }),
    )
  })

const stopWatchingGoogleCalendarE = (googleAccount: ConvexGoogleAccount, googleCalendar: ConvexGoogleCalendar) => {
  if (!googleCalendar.webhookChannelId || !googleCalendar.webhookResourceId) {
    return Effect.sync(() => {
      logger.debug('No webhook channel or resource id found for calendar', {
        calendarId: googleCalendar.calendarId,
        _id: googleCalendar._id,
      })
    })
  }

  return Effect.gen(function* () {
    logger.debug('Stopping watcher for calendar', {
      calendarId: googleCalendar.calendarId,
      _id: googleCalendar._id,
    })

    const auth = yield* GoogleAuthService
    const calendarApi = yield* GoogleCalendarApi
    const token = yield* auth.getAccessToken(googleAccount.refresh_token)

    yield* withGoogleRetry(
      calendarApi.stopChannel({
        accessToken: token,
        channelId: googleCalendar.webhookChannelId!,
        resourceId: googleCalendar.webhookResourceId!,
      }),
    ).pipe(
      Effect.catchTag('GoogleApiError', (e) =>
        e.status === 404
          ? Effect.sync(() =>
              logger.debug('Webhook channel already expired or invalid', {
                calendarId: googleCalendar.calendarId,
                channelId: googleCalendar.webhookChannelId,
              }),
            )
          : Effect.fail(e),
      ),
    )

    yield* clearWebhookFieldsE(googleCalendar._id)
  })
}

const startWatchingGoogleCalendarE = (googleAccount: ConvexGoogleAccount, googleCalendar: ConvexGoogleCalendar) =>
  Effect.gen(function* () {
    logger.debug('Starting watcher for calendar', {
      calendarId: googleCalendar.calendarId,
      _id: googleCalendar._id,
    })

    const auth = yield* GoogleAuthService
    const calendarApi = yield* GoogleCalendarApi
    const token = yield* auth.getAccessToken(googleAccount.refresh_token)
    const channelId = uuid()

    const webhookUrl =
      __google_redirect_url__ + '/v1/integrations/calendar/sync/' + encodeURIComponent(googleCalendar.calendarId)

    const data = yield* withGoogleRetry(
      calendarApi.watchCalendar({
        accessToken: token,
        calendarId: googleCalendar.calendarId,
        channelId,
        webhookUrl,
      }),
    ).pipe(
      Effect.map((r) => r as { resourceId: string; expiration: string } | null),
      Effect.catchTag('GoogleApiError', (e) => {
        if (e.status === 404) {
          logger.debug('Got 404 error from /event/watch - calendar not found', {
            calendarId: googleCalendar.calendarId,
            message: e.message,
          })
          return markWebhookUnsupportedE(googleCalendar._id).pipe(
            Effect.map(() => null as { resourceId: string; expiration: string } | null),
          )
        }
        if (isPushNotSupportedForWatch(e)) {
          logger.debug('Push notifications not supported for this calendar, marking as unsupported', {
            calendarId: googleCalendar.calendarId,
            calendarName: googleCalendar.calendarName,
          })
          return markWebhookUnsupportedE(googleCalendar._id).pipe(
            Effect.map(() => null as { resourceId: string; expiration: string } | null),
          )
        }
        return Effect.fail(e)
      }),
    )

    if (!data) return null

    logger.debug('Got webhook channel data', data)

    yield* Effect.tryPromise({
      try: () =>
        convexGoogleCalendars.update({
          id: googleCalendar._id,
          webhookChannelId: channelId,
          webhookExpiration: data.expiration,
          webhookResourceId: data.resourceId,
          isWebhookSupported: true,
        }),
      catch: (err) =>
        new ConvexLookupError({
          operation: 'googleCalendars.update.saveWebhook',
          entityId: googleCalendar._id,
          message: String(get(err, 'message', err)),
        }),
    }).pipe(
      Effect.tapError((err) =>
        Effect.sync(() =>
          logger.warn('Failed to persist webhook subscription', {
            calendarId: googleCalendar.calendarId,
            message: get(err, 'message', String(err)),
          }),
        ),
      ),
    )

    logger.debug('Successfully started watcher for calendar', {
      calendarId: googleCalendar.calendarId,
      channelId,
    })

    return data
  })

export const watchGoogleCalendarE = (user: SyncUser, skipSync = false) =>
  Effect.gen(function* () {
    const googleAccounts = yield* Effect.tryPromise({
      try: () => convexGoogleAccounts.listByUserId({ userId: user.id }),
      catch: (err) =>
        new ConvexLookupError({
          operation: 'googleAccounts.listByUserId',
          entityId: user.id,
          message: String(get(err, 'message', err)),
        }),
    })

    logger.debug('Processing Google accounts - ' + map(googleAccounts ?? [], 'accountEmail').join(', '))

    if (!googleAccounts || size(googleAccounts) === 0) return

    yield* Effect.forEach(
      googleAccounts,
      (googleAccount) =>
        Effect.gen(function* () {
          logger.debug('Processing Google account', {
            _id: googleAccount._id,
            accountEmail: googleAccount.accountEmail,
          })

          yield* addChildCalendarsE(googleAccount, user).pipe(
            Effect.catch((err) =>
              Effect.sync(() =>
                logger.error('Error adding child calendars', {
                  accountId: googleAccount._id,
                  error: String(get(err, 'message', err)),
                }),
              ),
            ),
          )

          const childCalendarsRaw = yield* Effect.tryPromise({
            try: () => convexGoogleCalendars.listByGoogleAccountId(googleAccount._id),
            catch: (err) =>
              new ConvexLookupError({
                operation: 'googleCalendars.listByGoogleAccountId',
                entityId: googleAccount._id,
                message: String(get(err, 'message', err)),
              }),
          })

          if (!childCalendarsRaw) return
          const childCalendars: ConvexGoogleCalendar[] = childCalendarsRaw

          yield* Effect.forEach(
            childCalendars,
            (googleCalendar) =>
              withCalendarLockE(
                googleCalendar.calendarId,
                Effect.gen(function* () {
                  logger.debug('Processing Google calendar', {
                    calendarId: googleCalendar.calendarId,
                    _id: googleCalendar._id,
                  })

                  if (googleCalendar.isSyncActive === false) {
                    logger.debug('Skipping calendar with isSyncActive=false', {
                      calendarId: googleCalendar.calendarId,
                      calendarName: googleCalendar.calendarName,
                    })
                    return
                  }

                  if (googleCalendar.webhookChannelId && googleCalendar.webhookResourceId) {
                    if (isWebhookExpired(googleCalendar)) {
                      logger.debug('Webhook expired, stopping and renewing', {
                        calendarId: googleCalendar.calendarId,
                        expirationTime: googleCalendar.webhookExpiration,
                      })
                    }
                    yield* stopWatchingGoogleCalendarE(googleAccount, googleCalendar)
                  }

                  if (googleCalendar.isWebhookSupported !== false) {
                    yield* startWatchingGoogleCalendarE(googleAccount, googleCalendar)
                  }

                  if (!skipSync) {
                    yield* syncEventsWithGoogleEventE(
                      user,
                      googleAccount,
                      googleCalendar,
                      googleCalendar.syncToken || '',
                    )
                  }
                }).pipe(
                  Effect.catch((error) =>
                    Effect.gen(function* () {
                      logger.error('Error processing calendar', {
                        calendarId: googleCalendar.calendarId,
                        calendarName: googleCalendar.calendarName,
                        error: get(error, 'message', String(error)),
                        userId: user._id,
                      })

                      if (shouldMarkCalendarInactive(error)) {
                        logger.warn('Calendar access denied, marking as inactive', {
                          calendarId: googleCalendar.calendarId,
                        })
                        yield* Effect.tryPromise({
                          try: () =>
                            convexGoogleCalendars.update({
                              id: googleCalendar._id,
                              isSyncActive: false,
                            }),
                          catch: () => 'mark_inactive_failed' as const,
                        }).pipe(
                          Effect.catch((err) =>
                            Effect.sync(() =>
                              logger.warn('Failed to mark calendar inactive after auth error', {
                                calendarId: googleCalendar.calendarId,
                                error: String(err),
                              }),
                            ),
                          ),
                        )
                      }
                    }),
                  ),
                ),
              ),
            { concurrency: 1 },
          )
        }),
      { concurrency: 1 },
    )
  })
