import { Effect, Result, Schema } from 'effect'
import { compact, filter, get, groupBy, map } from 'lodash'
import logger from '../../../modules/logger'
import {
  convexTasks,
  convexTeams,
  convexGoogleAccounts,
  convexGoogleCalendars,
  validateConvexTeamAccess,
  type ConvexGoogleCalendar,
} from '../../../modules/convex'
import { ConvexLookupError, GoogleNotFoundError, ValidationError } from '../errors'
import type { RouteErrorOverride } from '../express'
import { GoogleBackgroundSync } from '../services/GoogleBackgroundSync'
import { type SyncUser, syncEventsWithGoogleEventE } from './google-sync-events'

const UpdateCalendarBodyBaseSchema = Schema.Struct({
  isSyncActive: Schema.optional(Schema.Boolean),
  targetTeamId: Schema.optional(Schema.String),
})

export const decodeUpdateCalendarBody = (body: unknown) =>
  Schema.decodeUnknownEffect(UpdateCalendarBodyBaseSchema)(body).pipe(
    Effect.mapError(
      (schemaError) =>
        new ValidationError({
          message: schemaError.message,
          field: 'body',
        }),
    ),
    Effect.flatMap((parsed) =>
      parsed.isSyncActive === undefined && parsed.targetTeamId === undefined
        ? Effect.fail(
            new ValidationError({
              message: 'At least one field (isSyncActive or targetTeamId) is required',
              field: 'body',
            }),
          )
        : Effect.succeed(parsed),
    ),
  )

export const patchCalendarResolveError = (
  e: ConvexLookupError | GoogleNotFoundError | ValidationError,
): RouteErrorOverride | undefined => {
  if (e == null || typeof e !== 'object') {
    return undefined
  }
  if (e._tag === 'ConvexLookupError') {
    if (e.operation === 'googleCalendars.update.targetTeam') {
      return {
        field: 'targetTeamId',
        status: 503,
        message: 'Failed to persist target team update. Please try again later.',
      }
    }
    if (e.operation === 'tasks.reassignCalendarTasks') {
      return {
        field: 'targetTeamId',
        status: 503,
        message: 'Failed to reassign calendar tasks. Please try again later.',
      }
    }
    if (e.operation === 'googleCalendars.update.syncActive') {
      return {
        field: 'isSyncActive',
        status: 503,
        message: 'Failed to persist sync status update. Please try again later.',
      }
    }
  }
  return undefined
}

export const listGoogleAccountsE = (userId: string) =>
  Effect.gen(function* () {
    const [accounts, calendars] = yield* Effect.all(
      [
        Effect.tryPromise({
          try: () => convexGoogleAccounts.listByUserId({ userId }),
          catch: (err) =>
            new ConvexLookupError({
              operation: 'googleAccounts.listByUserId',
              entityId: userId,
              message: String(get(err, 'message', err)),
            }),
        }),
        Effect.tryPromise({
          try: () => convexGoogleCalendars.listByUserId({ userId }),
          catch: (err) =>
            new ConvexLookupError({
              operation: 'googleCalendars.listByUserId',
              entityId: userId,
              message: String(get(err, 'message', err)),
            }),
        }),
      ],
      { concurrency: 2 },
    )

    if (accounts == null || calendars == null) {
      yield* Effect.fail(
        new ConvexLookupError({
          operation: 'googleAccounts.listByUserId',
          entityId: userId,
          message: 'Calendar data temporarily unavailable',
        }),
      )
    }

    const calendarsByAccountId = groupBy(calendars as NonNullable<typeof calendars>, 'googleAccountId')
    const REQUIRED_SCOPES = ['https://www.googleapis.com/auth/calendar.readonly']

    const accountsWithCalendars = map(
      accounts as NonNullable<typeof accounts>,
      ({ refresh_token: _refreshToken, ...account }) => {
        const grantedScopes = compact((account.scope || '').split(' '))
        const missingRequiredScopes = filter(REQUIRED_SCOPES, (s) => !grantedScopes.includes(s))
        return {
          ...account,
          grantedScopes,
          missingRequiredScopes,
          isProperlyConnected: missingRequiredScopes.length === 0,
          calendars: calendarsByAccountId[account._id] ?? [],
        }
      },
    )

    return accountsWithCalendars
  })

export const reassignFutureCalendarTasksForCalendarE = (
  convexOwnerId: string,
  calendarId: string,
  targetTeamId: string,
  fallbackOwnerId?: string,
  googleCalendarId?: string,
): Effect.Effect<number, ConvexLookupError> =>
  Effect.tryPromise({
    try: () =>
      convexTasks.reassignCalendarTasks({
        ownerId: convexOwnerId,
        fallbackOwnerId,
        calendarId,
        targetTeamId,
        ...(googleCalendarId && { googleCalendarId }),
      }),
    catch: (err) =>
      new ConvexLookupError({
        operation: 'tasks.reassignCalendarTasks',
        entityId: calendarId,
        message: String(get(err, 'message', err)),
      }),
  }).pipe(
    Effect.filterOrFail(
      (count): count is number => count !== null,
      () => {
        logger.error('Convex reassignCalendarTasks unavailable — aborting reassignment', {
          convexOwnerId,
          calendarId,
          targetTeamId,
          googleCalendarId,
        })
        return new ConvexLookupError({
          operation: 'tasks.reassignCalendarTasks',
          entityId: convexOwnerId,
          message: 'Convex reassignCalendarTasks unavailable — aborting reassignment',
        })
      },
    ),
  )

export const patchCalendarSyncE = (
  userId: string,
  user: { id: string; clerkId?: string; email: string },
  calendarId: string,
  body: unknown,
) =>
  Effect.gen(function* () {
    const { isSyncActive, targetTeamId } = yield* decodeUpdateCalendarBody(body)

    const calendar = yield* Effect.tryPromise({
      try: () => convexGoogleCalendars.getById(calendarId),
      catch: (err) =>
        new ConvexLookupError({
          operation: 'googleCalendars.getById',
          entityId: calendarId,
          message: String(get(err, 'message', err)),
        }),
    }).pipe(
      Effect.filterOrFail(
        (cal): cal is ConvexGoogleCalendar => cal != null,
        () => new GoogleNotFoundError({ resourceId: calendarId }),
      ),
      Effect.filterOrFail(
        (cal) => cal.userId === userId,
        () => new GoogleNotFoundError({ resourceId: calendarId }),
      ),
    )

    const wasSyncActive = calendar.isSyncActive !== false
    let migratedFutureCalendarTasks = 0

    if (targetTeamId !== undefined) {
      const convexTeam = yield* Effect.tryPromise({
        try: () => convexTeams.getById(targetTeamId),
        catch: (err) =>
          new ConvexLookupError({
            operation: 'teams.getById',
            entityId: targetTeamId,
            message: String(get(err, 'message', err)),
          }),
      }).pipe(
        Effect.filterOrFail(
          (t) => t != null,
          () =>
            new ValidationError({
              message: 'You do not have access to this team',
              field: 'targetTeamId',
            }),
        ),
      )

      if (!validateConvexTeamAccess(convexTeam, [user.id])) {
        yield* Effect.fail(
          new ValidationError({
            message: 'You do not have access to this team',
            field: 'targetTeamId',
          }),
        )
      }

      const effectiveTeamId = convexTeam._id
      const previousTargetTeamId = calendar.targetTeamId
      if (previousTargetTeamId !== effectiveTeamId) {
        const teamUpdateResult = yield* Effect.tryPromise({
          try: () =>
            convexGoogleCalendars.update({
              id: calendar._id,
              targetTeamId: effectiveTeamId,
            }),
          catch: (err) =>
            new ConvexLookupError({
              operation: 'googleCalendars.update.targetTeam',
              entityId: calendar._id,
              message: String(get(err, 'message', err)),
            }),
        })

        if (!teamUpdateResult) {
          yield* Effect.fail(
            new ConvexLookupError({
              operation: 'googleCalendars.update.targetTeam',
              entityId: calendar._id,
              message: 'Failed to persist target team update. Please try again later.',
            }),
          )
        }

        const reassignOutcome = yield* Effect.result(
          reassignFutureCalendarTasksForCalendarE(
            user.id,
            calendar.calendarId,
            convexTeam._id,
            undefined,
            calendar._id,
          ),
        )

        if (Result.isFailure(reassignOutcome)) {
          logger.error('Task reassignment failed after calendar update persisted', {
            calendarId: calendar._id,
            previousTargetTeamId,
            effectiveTeamId,
            userId: user.id,
            error: reassignOutcome.failure,
          })
          const rollback = yield* Effect.promise(async () => {
            try {
              return await convexGoogleCalendars.update({
                id: calendar._id,
                targetTeamId: previousTargetTeamId,
              })
            } catch {
              return null
            }
          })
          if (!rollback) {
            logger.error('Rollback of targetTeamId also failed – calendar/tasks may be diverged', {
              calendarId: calendar._id,
              previousTargetTeamId,
              effectiveTeamId,
            })
          }
          yield* Effect.fail(
            new ConvexLookupError({
              operation: 'tasks.reassignCalendarTasks',
              entityId: calendar._id,
              message: 'Failed to reassign calendar tasks. Please try again later.',
            }),
          )
        } else {
          migratedFutureCalendarTasks = reassignOutcome.success
        }
      }
    }

    if (isSyncActive !== undefined) {
      const syncUpdateResult = yield* Effect.tryPromise({
        try: () =>
          convexGoogleCalendars.update({
            id: calendar._id,
            isSyncActive,
          }),
        catch: (err) =>
          new ConvexLookupError({
            operation: 'googleCalendars.update.syncActive',
            entityId: calendar._id,
            message: String(get(err, 'message', err)),
          }),
      })

      if (!syncUpdateResult) {
        yield* Effect.fail(
          new ConvexLookupError({
            operation: 'googleCalendars.update.syncActive',
            entityId: calendar._id,
            message: 'Failed to persist sync status update. Please try again later.',
          }),
        )
      }
    }

    const updatedCalendar = yield* Effect.tryPromise({
      try: () => convexGoogleCalendars.getById(calendar._id),
      catch: (err) =>
        new ConvexLookupError({
          operation: 'googleCalendars.getById.afterUpdate',
          entityId: calendar._id,
          message: String(get(err, 'message', err)),
        }),
    })

    if (!wasSyncActive && isSyncActive === true) {
      const googleAccount = yield* Effect.tryPromise({
        try: () => convexGoogleAccounts.getById(calendar.googleAccountId),
        catch: (err) =>
          new ConvexLookupError({
            operation: 'googleAccounts.getById',
            entityId: calendar.googleAccountId,
            message: String(get(err, 'message', err)),
          }),
      })

      const calOut = updatedCalendar ?? calendar

      if (googleAccount) {
        const syncUser: SyncUser = {
          _id: user.id,
          id: user.id,
          clerkId: user.clerkId,
          email: user.email || '',
        }
        const bg = yield* GoogleBackgroundSync
        yield* bg.requestEventSync(syncUser, googleAccount, calOut, calOut.syncToken || '')
      } else {
        logger.warn('Google account not found while re-enabling calendar sync', {
          userId: user.id,
          calendarId: calendar._id,
          googleAccountId: calendar.googleAccountId,
        })
      }
    }

    return {
      ...(updatedCalendar ?? calendar),
      migratedFutureCalendarTasks,
    }
  })

export const resyncCalendarE = (
  user: {
    id: string
    clerkId?: string
    email: string
  },
  calendarId: string,
) =>
  Effect.gen(function* () {
    const calendar = yield* Effect.tryPromise({
      try: () => convexGoogleCalendars.getById(calendarId),
      catch: (err) =>
        new ConvexLookupError({
          operation: 'googleCalendars.getById',
          entityId: calendarId,
          message: String(get(err, 'message', err)),
        }),
    }).pipe(
      Effect.filterOrFail(
        (cal): cal is ConvexGoogleCalendar => cal != null,
        () => new GoogleNotFoundError({ resourceId: calendarId }),
      ),
      Effect.filterOrFail(
        (cal) => cal.userId === user.id,
        () => new GoogleNotFoundError({ resourceId: calendarId }),
      ),
    )

    if (calendar.isSyncActive === false) {
      yield* Effect.fail(
        new ValidationError({
          message: 'Calendar sync is not active',
          field: 'calendar',
        }),
      )
    }

    const googleAccount = yield* Effect.tryPromise({
      try: () => convexGoogleAccounts.getById(calendar.googleAccountId),
      catch: (err) =>
        new ConvexLookupError({
          operation: 'googleAccounts.getById',
          entityId: calendar.googleAccountId,
          message: String(get(err, 'message', err)),
        }),
    }).pipe(
      Effect.filterOrFail(
        (acc) => acc != null,
        () =>
          new ValidationError({
            message: 'Google account not found',
            field: 'googleAccount',
          }),
      ),
    )

    const syncUser: SyncUser = {
      _id: user.id,
      id: user.id,
      clerkId: user.clerkId,
      email: user.email || '',
    }

    yield* syncEventsWithGoogleEventE(syncUser, googleAccount, calendar, calendar.syncToken || '')

    return { message: 'Resync triggered successfully' } as const
  })
