import { createClerkClient } from '@clerk/backend'
import { Effect } from 'effect'
import { chunk, compact, find, get, includes, map, size } from 'lodash'
import { DateTime } from 'luxon'
import { __clerk_secret_key__ } from '../../../constants'
import logger from '../../../modules/logger'
import {
  convexTasks,
  convexTeams,
  convexUsers,
  convexGoogleCalendars,
  convexGoogleAccounts,
  validateConvexTeamAccess,
  type ConvexGoogleAccount,
  type ConvexGoogleCalendar,
  type ConvexTeam,
  type ConvexUser,
} from '../../../modules/convex'
import { QStashService } from '../services/QStashService'
import { ConvexLookupError } from '../errors'
import { getEventsE, primeSyncTokenE } from './google-api'

export interface SyncUser {
  _id: string
  id: string
  clerkId?: string
  email: string
}

export const toSyncUser = (convexUser: ConvexUser): SyncUser => ({
  _id: convexUser._id,
  id: convexUser._id,
  clerkId: convexUser.clerkId,
  email: convexUser.email,
})

const clerkClient = createClerkClient({
  secretKey: __clerk_secret_key__,
})

export const resolveConvexUserIdE = (user: SyncUser): Effect.Effect<string, ConvexLookupError> =>
  Effect.tryPromise({
    try: () => convexUsers.getById(user.id),
    catch: (err) =>
      new ConvexLookupError({
        operation: 'users.getById',
        entityId: user.id,
        message: String(get(err, 'message', err)),
      }),
  }).pipe(
    Effect.filterOrFail(
      (convexUser): convexUser is ConvexUser => convexUser != null,
      () =>
        new ConvexLookupError({
          operation: 'users.getById',
          entityId: user.id,
          message: `Convex user not found for user ${user.id}`,
        }),
    ),
    Effect.map((convexUser) => convexUser._id),
  )

export const archiveFutureRecurringTasksE = (
  seriesId: string,
  convexUserId: string,
  fallbackOwnerId?: string,
): Effect.Effect<void, never> =>
  Effect.tryPromise({
    try: async () => {
      const nowMs = DateTime.now().toMillis()
      return convexTasks.archiveByGoogleSeries({
        seriesId,
        ownerId: convexUserId,
        fallbackOwnerId,
        afterTimeMs: nowMs,
      })
    },
    catch: (err) => err,
  }).pipe(
    Effect.tap((count) =>
      Effect.sync(() =>
        logger.info('Archived future recurring tasks via Convex', {
          seriesId,
          archivedCount: count ?? 0,
        }),
      ),
    ),
    Effect.catch((error) =>
      Effect.sync(() => {
        logger.error('Error archiving future recurring tasks', {
          seriesId,
          convexUserId,
          error: get(error, 'message', String(error)),
        })
      }),
    ),
    Effect.asVoid,
  )

export const getInboxTeamForUserE = (
  userId: string,
  fallbackUserId?: string,
): Effect.Effect<ConvexTeam, ConvexLookupError> =>
  Effect.tryPromise({
    try: () =>
      convexTeams.listByMember({
        memberId: userId,
        fallbackMemberId: fallbackUserId,
        isActive: true,
      }),
    catch: (err) =>
      new ConvexLookupError({
        operation: 'teams.listByMember',
        entityId: userId,
        message: String(get(err, 'message', err)),
      }),
  }).pipe(
    Effect.map((teams) => (teams ? (find(teams, (t) => t.isDeletable === false) ?? null) : null)),
    Effect.filterOrFail(
      (team): team is ConvexTeam => team != null,
      () =>
        new ConvexLookupError({
          operation: 'getInboxTeamForUser',
          entityId: userId,
          message: 'No inbox team found for user',
        }),
    ),
  )

export const getTargetTeamForCalendarE = (
  userId: string,
  googleCalendar: ConvexGoogleCalendar,
  userIds?: string[],
): Effect.Effect<ConvexTeam, ConvexLookupError> =>
  Effect.gen(function* () {
    if (googleCalendar.targetTeamId) {
      const candidateIds = userIds || [userId]

      const convexTeam = yield* Effect.tryPromise({
        try: () => convexTeams.getById(googleCalendar.targetTeamId!),
        catch: (err) =>
          new ConvexLookupError({
            operation: 'teams.getById',
            entityId: googleCalendar.targetTeamId,
            message: String(get(err, 'message', err)),
          }),
      })

      if (convexTeam) {
        if (validateConvexTeamAccess(convexTeam, candidateIds)) {
          return convexTeam
        }
        logger.warn('Configured target team exists in Convex but user lacks access, falling back to inbox team', {
          userId,
          calendarId: googleCalendar.calendarId,
          targetTeamId: googleCalendar.targetTeamId,
        })
      } else {
        logger.warn('Configured target team not resolvable in Convex, falling back to inbox team', {
          userId,
          calendarId: googleCalendar.calendarId,
          targetTeamId: googleCalendar.targetTeamId,
        })
      }
    }

    const fallbackId = userIds ? find(userIds, (id) => id !== userId) : undefined
    return yield* getInboxTeamForUserE(userId, fallbackId)
  })

export const getUserClerkEmailsE = (user: SyncUser): Effect.Effect<string[], never> => {
  if (!user.clerkId) {
    return Effect.succeed([user.email])
  }

  return Effect.tryPromise({
    try: async () => {
      const clerkUser = await clerkClient.users.getUser(user.clerkId!)
      const emails = map(clerkUser.emailAddresses, (e) => e.emailAddress)
      return size(emails) > 0 ? emails : [user.email]
    },
    catch: (err) => err,
  }).pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        logger.warn('Failed to fetch Clerk emails, falling back to local email', {
          userId: user._id,
          clerkId: user.clerkId,
          error: get(error, 'message', String(error)),
        })
        return [user.email]
      }),
    ),
  )
}

const lookupError = (operation: string, entityId: string, message: string) =>
  new ConvexLookupError({ operation, entityId, message })

const loadCalendar = (
  load: () => Promise<ConvexGoogleCalendar | null>,
  operation: string,
  entityId: string,
  notFoundMessage: string,
) =>
  Effect.tryPromise({
    try: load,
    catch: (err) => lookupError(operation, entityId, String(err)),
  }).pipe(
    Effect.filterOrFail(
      (cal): cal is ConvexGoogleCalendar => cal != null,
      () => lookupError(operation, entityId, notFoundMessage),
    ),
  )

const loadConnectedAccount = (googleAccountId: string) =>
  Effect.tryPromise({
    try: () => convexGoogleAccounts.getById(googleAccountId),
    catch: (err) => lookupError('getGoogleAccountById', googleAccountId, String(err)),
  }).pipe(
    Effect.filterOrFail(
      (acc): acc is ConvexGoogleAccount => acc != null,
      () => lookupError('getGoogleAccountById', googleAccountId, `Google account not found: ${googleAccountId}`),
    ),
  )

const assertCalendarOwnership = (userId: string, googleCalendar: ConvexGoogleCalendar, fallbackUserId?: string) =>
  Effect.gen(function* () {
    const candidateIds = compact([userId, fallbackUserId])
    const calendarUserId = get(googleCalendar, 'userId')

    if (!includes(candidateIds, calendarUserId)) {
      logger.warn('getGoogleAccountFromCalendar: userId does not match calendar owner', {
        userId,
        fallbackUserId,
        calendarUserId,
      })
      yield* Effect.fail(
        lookupError('getGoogleAccountFromCalendar', get(googleCalendar, '_id'), 'userId does not match calendar owner'),
      )
    }
  })

const resolveConnectedAccount = (userId: string, googleCalendar: ConvexGoogleCalendar, fallbackUserId?: string) =>
  Effect.gen(function* () {
    yield* assertCalendarOwnership(userId, googleCalendar, fallbackUserId)
    return yield* loadConnectedAccount(get(googleCalendar, 'googleAccountId'))
  })

const resolveCalendarAndAccount = (
  userId: string,
  googleCalendarE: Effect.Effect<ConvexGoogleCalendar, ConvexLookupError>,
  fallbackUserId?: string,
) =>
  Effect.gen(function* () {
    const googleCalendar = yield* googleCalendarE
    const googleAccount = yield* resolveConnectedAccount(userId, googleCalendar, fallbackUserId)
    return { googleCalendar, googleAccount }
  })

const loadAccountsForUser = (userId: string, fallbackUserId?: string) =>
  Effect.tryPromise({
    try: () =>
      convexGoogleAccounts.listByUserId({
        userId,
        fallbackUserId,
      }),
    catch: (err) => lookupError('listByUserId', userId, String(err)),
  }).pipe(
    Effect.filterOrFail(
      (accounts): accounts is ConvexGoogleAccount[] => accounts != null && size(accounts) > 0,
      () => lookupError('listByUserId', userId, 'No Google accounts for user'),
    ),
  )

export const getGoogleAccountFromCalendarE = (
  userId: string,
  googleCalendar: ConvexGoogleCalendar,
  fallbackUserId?: string,
) => resolveConnectedAccount(userId, googleCalendar, fallbackUserId)

export const getGoogleCalendarAndAccountForUserE = (userId: string, calendarId: string, fallbackUserId?: string) =>
  resolveCalendarAndAccount(
    userId,
    loadCalendar(
      () =>
        convexGoogleCalendars.findByUserAndCalendarId({
          userId,
          calendarId,
          fallbackUserId,
        }),
      'findByUserAndCalendarId',
      calendarId,
      `Google calendar not found: ${calendarId}`,
    ),
    fallbackUserId,
  )

export const getGoogleCalendarAndAccountByWebhookResourceIdE = (
  userId: string,
  webhookResourceId: string,
  fallbackUserId?: string,
) =>
  Effect.gen(function* () {
    const googleAccounts = yield* loadAccountsForUser(userId, fallbackUserId)
    return yield* resolveCalendarAndAccount(
      userId,
      loadCalendar(
        () =>
          convexGoogleCalendars.findByAccountIdsAndWebhookResourceId({
            googleAccountIds: map(googleAccounts, '_id'),
            webhookResourceId,
          }),
        'findByAccountIdsAndWebhookResourceId',
        webhookResourceId,
        `Google calendar not found for webhook: ${webhookResourceId}`,
      ),
      fallbackUserId,
    )
  })

export const syncEventsWithGoogleEventE = (
  user: SyncUser,
  googleAccount: ConvexGoogleAccount,
  googleCalendar: ConvexGoogleCalendar,
  syncToken: string,
  pageToken?: string,
) =>
  Effect.gen(function* () {
    if (!syncToken && !pageToken) {
      logger.info('Empty sync token — priming without importing historical events', {
        calendarId: googleCalendar.calendarId,
        userId: user._id,
      })
      yield* primeSyncTokenE(googleAccount, googleCalendar)
      return
    }

    const { events, nextSyncToken, nextPageToken } = yield* getEventsE(
      googleAccount,
      googleCalendar,
      syncToken,
      pageToken,
    )

    logger.debug(`Found ${events.length} events with nextSyncToken ${nextSyncToken} and nextPageToken ${nextPageToken}`)

    const qstash = yield* QStashService
    const batches = chunk(events, 10)

    for (let i = 0; i < batches.length; i++) {
      yield* Effect.forEach(
        batches[i],
        (e) =>
          qstash.publishSyncEvent({
            eventId: e.id,
            calendarId: googleCalendar.calendarId,
            userId: user.id,
            googleCalendarId: googleCalendar._id,
          }),
        { concurrency: 10 },
      )

      if (i + 1 < batches.length) {
        yield* Effect.sleep('100 millis')
      }
    }

    if (!nextSyncToken && nextPageToken) {
      yield* qstash.publishSyncWithNextToken({
        webhookResourceId: googleCalendar.webhookResourceId || '',
        userId: user.id,
        nextSyncToken: syncToken,
        nextPageToken,
      })
    } else if (nextSyncToken && !nextPageToken) {
      yield* Effect.tryPromise({
        try: () =>
          convexGoogleCalendars.update({
            id: googleCalendar._id,
            syncToken: nextSyncToken,
          }),
        catch: (err) =>
          new ConvexLookupError({
            operation: 'updateSyncToken',
            entityId: googleCalendar._id,
            message: String(err),
          }),
      })
      logger.debug('Updated sync token', {
        calendarId: googleCalendar.calendarId,
        newSyncToken: nextSyncToken.substring(0, 20) + '...',
      })
    } else if (!nextSyncToken && !nextPageToken && events.length === 0) {
      logger.debug('No events to sync', {
        calendarId: googleCalendar.calendarId,
      })
    } else {
      logger.warn('Unexpected sync state', {
        calendarId: googleCalendar.calendarId,
        nextSyncToken: !!nextSyncToken,
        nextPageToken: !!nextPageToken,
        eventsCount: events.length,
      })
    }
  })
