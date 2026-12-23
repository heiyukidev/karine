import { createHmac, timingSafeEqual } from 'node:crypto'
import { Effect, Result } from 'effect'
import { get, includes, join, map, reject, size } from 'lodash'
import logger from '../../../modules/logger'
import { toSyncUser } from './google-sync-events'
import { GoogleAuthService } from '../services/GoogleAuthService'
import { QStashService } from '../services/QStashService'
import { GoogleBackgroundSync } from '../services/GoogleBackgroundSync'
import { ConvexLookupError, GoogleAuthError, ValidationError, WebhookError } from '../errors'
import {
  convexGoogleAccounts,
  convexGoogleCalendars,
  convexUsers,
  type ConvexGoogleCalendar,
} from '../../../modules/convex'
import {
  __app_url__,
  __google_client_id__,
  __google_client_secret__,
  __google_redirect_url__,
} from '../../../constants'

const STATE_TTL_MS = 10 * 60 * 1000

const getStateSecret = (): string => {
  const secret = process.env.OAUTH_STATE_SECRET || __google_client_secret__
  if (!secret) throw new Error('No signing secret available for OAuth state')
  return secret
}

export const signOAuthState = (userId: string, orgId: string, teamId: string): string => {
  const exp = Date.now() + STATE_TTL_MS
  const payload = `${userId}.${orgId}.${teamId}.${exp}`
  const sig = createHmac('sha256', getStateSecret()).update(payload).digest('hex')
  return `${payload}.${sig}`
}

const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
]

export const buildConnectedAccountAuthUrl = (input: {
  userId: string
  orgId: string
  teamId: string
  loginHint?: string
}): Effect.Effect<string, GoogleAuthError> =>
  Effect.gen(function* () {
    if (!__google_client_id__ || !__google_redirect_url__) {
      logger.error('Google OAuth env not configured for calendar link', {
        hasClientId: !!__google_client_id__,
        hasRedirectUrl: !!__google_redirect_url__,
      })
      return yield* Effect.fail(
        new GoogleAuthError({
          message: 'Google Calendar linking is not configured on this server.',
        }),
      )
    }

    const state = signOAuthState(input.userId, input.orgId, input.teamId)
    const redirectUri = `${__google_redirect_url__}/v1/integrations/calendar/callback`
    return (
      `https://accounts.google.com/o/oauth2/v2/auth` +
      `?client_id=${encodeURIComponent(__google_client_id__)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&response_type=code` +
      `&scope=${encodeURIComponent(join(GOOGLE_CALENDAR_SCOPES, ' '))}` +
      `&access_type=offline` +
      `&prompt=consent` +
      `&state=${encodeURIComponent(state)}` +
      (input.loginHint ? `&login_hint=${encodeURIComponent(input.loginHint)}` : '')
    )
  })

export const verifyQstashSignatureE = (
  signature: string | undefined,
  body: string,
): Effect.Effect<void, WebhookError, QStashService> =>
  Effect.gen(function* () {
    if (!signature) {
      return yield* Effect.fail(new WebhookError({ reason: 'missing_signature' }))
    }
    const qstash = yield* QStashService
    return yield* qstash.verifySignature({ signature, body })
  })

type OAuthState = { userId: string; orgId: string; teamId: string }

const verifyOAuthState = (raw: string): OAuthState | null => {
  const lastDot = raw.lastIndexOf('.')
  if (lastDot === -1) return null
  const payload = raw.slice(0, lastDot)
  const sig = raw.slice(lastDot + 1)
  // Buffer.from(_, 'hex') drops trailing non-hex characters, so a padded signature would still match.
  if (!/^[0-9a-f]{64}$/.test(sig)) return null

  const expected = createHmac('sha256', getStateSecret()).update(payload).digest('hex')
  const sigBuf = Buffer.from(sig, 'hex')
  const expectedBuf = Buffer.from(expected, 'hex')
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) return null

  const parts = payload.split('.')
  if (parts.length !== 4) return null
  const [userId, orgId, teamId, expStr] = parts
  const exp = parseInt(expStr, 10)
  if (isNaN(exp) || Date.now() > exp) return null

  return { userId, orgId, teamId }
}

export const createOrUpdateGoogleEventAccountE = (
  userId: string,
  refreshToken: string,
  scope: string,
  fallbackUserId?: string,
): Effect.Effect<void, ConvexLookupError | GoogleAuthError, GoogleAuthService> =>
  Effect.gen(function* () {
    const auth = yield* GoogleAuthService
    const { email } = yield* auth.getUserInfo(refreshToken)

    const existing = yield* Effect.tryPromise({
      try: () =>
        convexGoogleAccounts.findByUserAndEmail({
          userId,
          accountEmail: email,
          fallbackUserId,
        }),
      catch: (err) =>
        new ConvexLookupError({
          operation: 'googleAccounts.findByUserAndEmail',
          entityId: userId,
          message: String(get(err, 'message', err)),
        }),
    })

    if (existing) {
      const needsOwnershipRewrite = existing.userId !== userId
      yield* Effect.tryPromise({
        try: () =>
          convexGoogleAccounts.update({
            id: existing._id,
            ...(needsOwnershipRewrite ? { userId } : {}),
            refresh_token: refreshToken,
            scope,
            isLegacyOnly: true,
          }),
        catch: (err) =>
          new ConvexLookupError({
            operation: 'googleAccounts.update',
            entityId: existing._id,
            message: String(get(err, 'message', err)),
          }),
      }).pipe(
        Effect.filterOrFail(
          (updateResult) => updateResult != null,
          () => {
            logger.error('Failed to persist Google account update', {
              accountId: existing._id,
              userId,
              accountEmail: email,
            })
            return new ConvexLookupError({
              operation: 'googleAccounts.update',
              entityId: existing._id,
              message: 'Google account update failed – Convex mutation returned null',
            })
          },
        ),
        Effect.asVoid,
      )

      if (needsOwnershipRewrite) {
        const linkedCalendars = yield* Effect.tryPromise({
          try: () => convexGoogleCalendars.listByGoogleAccountId(existing._id),
          catch: (err) =>
            new ConvexLookupError({
              operation: 'googleCalendars.listByGoogleAccountId',
              entityId: existing._id,
              message: String(get(err, 'message', err)),
            }),
        }).pipe(
          Effect.filterOrFail(
            (cals): cals is ConvexGoogleCalendar[] => cals != null,
            () =>
              new ConvexLookupError({
                operation: 'googleCalendars.listByGoogleAccountId',
                entityId: existing._id,
                message: 'Convex query returned null',
              }),
          ),
        )

        const staleCalendars = reject(linkedCalendars, { userId })

        yield* Effect.all(
          map(staleCalendars, (cal) =>
            Effect.tryPromise({
              try: () => convexGoogleCalendars.update({ id: cal._id, userId }),
              catch: (err) =>
                new ConvexLookupError({
                  operation: 'googleCalendars.update',
                  entityId: cal._id,
                  message: String(get(err, 'message', err)),
                }),
            }).pipe(
              Effect.filterOrFail(
                (r) => r != null,
                () =>
                  new ConvexLookupError({
                    operation: 'googleCalendars.update',
                    entityId: cal._id,
                    message: 'Calendar ownership rewrite failed – Convex returned null',
                  }),
              ),
            ),
          ),
          { concurrency: 'unbounded' },
        ).pipe(
          Effect.catchTag('ConvexLookupError', (calendarError) =>
            Effect.sync(() => {
              logger.error('Failed to rewrite ownership on some linked calendars', {
                accountId: existing._id,
                userId,
                message: calendarError.message,
              })
            }).pipe(Effect.andThen(() => Effect.fail(calendarError))),
          ),
        )
      }
    } else {
      const existingByEmail = yield* Effect.tryPromise({
        try: () => convexGoogleAccounts.findByAccountEmail(email),
        catch: (err) =>
          new ConvexLookupError({
            operation: 'googleAccounts.findByAccountEmail',
            entityId: email,
            message: String(get(err, 'message', err)),
          }),
      }).pipe(Effect.map((rows) => rows ?? []))

      if (size(existingByEmail) > 0) {
        const staleOwnerIds = map(existingByEmail, 'userId')
        logger.error(
          'Refusing to create Google account: account with same email exists under a different userId — likely incomplete migration',
          { userId, accountEmail: email, existingOwnerIds: staleOwnerIds },
        )
        yield* Effect.fail(
          new ConvexLookupError({
            operation: 'googleAccounts.refuseDuplicateEmail',
            entityId: email,
            message: `Google account for ${email} already exists under userId(s) [${staleOwnerIds.join(
              ', ',
            )}]. This looks like unmigrated data — refusing to create a duplicate. Re-run the ownership migration for this account before relinking.`,
          }),
        )
      }

      yield* Effect.tryPromise({
        try: () =>
          convexGoogleAccounts.upsert({
            userId,
            accountEmail: email,
            refresh_token: refreshToken,
            scope,
            isLegacyOnly: true,
          }),
        catch: (err) =>
          new ConvexLookupError({
            operation: 'googleAccounts.upsert',
            entityId: userId,
            message: String(get(err, 'message', err)),
          }),
      }).pipe(
        Effect.filterOrFail(
          (upsertResult) => upsertResult != null,
          () => {
            logger.error('Failed to create Google account', {
              userId,
              accountEmail: email,
            })
            return new ConvexLookupError({
              operation: 'googleAccounts.upsert',
              entityId: userId,
              message: 'Google account creation failed – Convex mutation returned null',
            })
          },
        ),
        Effect.asVoid,
      )
    }
  })

export type CalendarLinkErrorReason =
  | 'missing_code'
  | 'missing_state'
  | 'invalid_state'
  | 'auth_failed'
  | 'no_refresh_token'
  | 'missing_scope'
  | 'user_not_found'
  | 'account_save_failed'

export type CalendarLinkResult = { status: 'linked' } | { status: 'error'; reason: CalendarLinkErrorReason }

const linkError = (reason: CalendarLinkErrorReason): CalendarLinkResult => ({ status: 'error', reason })

const integrationsPathFor = (state: OAuthState | null): string => {
  const appRedirect = __app_url__ || '/'
  return state?.orgId && state.teamId
    ? `${appRedirect}/org/${state.orgId}/teams/${state.teamId}/settings/integrations`
    : `${appRedirect}/settings/integrations`
}

// The callback must not exchange the code: anyone can hand a victim a consent URL signed for themselves.
// completeCalendarLinkE exchanges it only once the signed-in user matches the user in the state.
export const oauthCallbackE = (code: string | undefined, rawState: string | undefined): Effect.Effect<string> =>
  Effect.sync(() => {
    const fallbackPath = integrationsPathFor(null)
    if (!code) {
      return `${fallbackPath}?google=error&reason=missing_code`
    }
    if (!rawState) {
      return `${fallbackPath}?google=error&reason=missing_state`
    }

    const stateResult = verifyOAuthState(rawState)
    if (!stateResult) {
      logger.warn('Invalid or expired OAuth state', { rawState })
      return `${fallbackPath}?google=error&reason=invalid_state`
    }

    const params = new URLSearchParams({ google: 'confirm', code, state: rawState })
    return `${integrationsPathFor(stateResult)}?${params.toString()}`
  })

export const completeCalendarLinkE = (
  authenticatedUserId: string,
  code: string | undefined,
  rawState: string | undefined,
): Effect.Effect<CalendarLinkResult, ValidationError, GoogleAuthService | GoogleBackgroundSync> =>
  Effect.gen(function* () {
    if (!code) return linkError('missing_code')
    if (!rawState) return linkError('missing_state')

    const stateResult = verifyOAuthState(rawState)
    if (!stateResult) {
      logger.warn('Invalid or expired OAuth state', { rawState })
      return linkError('invalid_state')
    }

    if (stateResult.userId !== authenticatedUserId) {
      logger.warn('Calendar link completion by a user other than the one who started it', {
        stateUserId: stateResult.userId,
        authenticatedUserId,
      })
      return yield* Effect.fail(new ValidationError({ message: 'Forbidden', field: 'user' }))
    }

    const auth = yield* GoogleAuthService
    const authResult = yield* Effect.result(auth.exchangeCode(code))
    if (Result.isFailure(authResult)) {
      logger.error('Google OAuth code exchange failed', {
        error: authResult.failure,
      })
      return linkError('auth_failed')
    }

    const { refreshToken, scope } = authResult.success

    if (!refreshToken) {
      logger.error('No refresh_token returned from Google OAuth')
      return linkError('no_refresh_token')
    }

    const REQUIRED_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly'
    if (!scope || !includes(scope.split(' '), REQUIRED_CALENDAR_SCOPE)) {
      logger.warn('OAuth completed without required calendar scope', {
        userId: stateResult.userId,
        grantedScope: scope,
      })
      return linkError('missing_scope')
    }

    const convexUser = yield* Effect.tryPromise({
      try: () => convexUsers.getById(stateResult.userId),
      catch: (err) => err,
    }).pipe(
      Effect.catch((err) =>
        Effect.sync(() => {
          logger.error('Failed to lookup user in Convex during calendar link', {
            userId: stateResult.userId,
            error: String(err),
          })
        }).pipe(Effect.map(() => null)),
      ),
    )

    if (!convexUser) {
      logger.error('User not found for calendar link', {
        userId: stateResult.userId,
      })
      return linkError('user_not_found')
    }

    const userId = convexUser._id

    const accountResult = yield* Effect.result(
      createOrUpdateGoogleEventAccountE(userId, refreshToken, scope, undefined),
    )
    if (Result.isFailure(accountResult)) {
      logger.error('createOrUpdateGoogleEventAccountE failed', {
        error: accountResult.failure,
        userId,
      })
      return linkError('account_save_failed')
    }

    const syncUser = toSyncUser(convexUser)
    const background = yield* GoogleBackgroundSync
    yield* background.requestWatch(syncUser)

    return { status: 'linked' } as const
  })
