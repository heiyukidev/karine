import { createClerkClient } from '@clerk/backend'
import { Router, Request, Response } from 'express'
import { Cause, Effect, Exit } from 'effect'
import { get, includes } from 'lodash'
import { MyRequest } from '../../types'
import {
  listGoogleAccountsE,
  patchCalendarResolveError,
  patchCalendarSyncE,
  resyncCalendarE,
} from '../../lib/effect/pipelines/google-events-settings'
import {
  buildConnectedAccountAuthUrl,
  completeCalendarLinkE,
  oauthCallbackE,
} from '../../lib/effect/pipelines/google-events-ingress'
import {
  qstashEventsBulkE,
  qstashEventSyncE,
  webhookCalendarSyncE,
} from '../../lib/effect/pipelines/google-events-intake'
import { setLogContext } from '../../modules/request-log-context'
import logger from '../../modules/logger'
import {
  extractAuthUser,
  handleEffectRedirect,
  handleEffectRoute,
  handleEffectRouteAlwaysOk,
  type RouteHandleOptions,
} from '../../lib/effect/express'
import { ClerkApiError, ConvexLookupError, GoogleNotFoundError, ValidationError } from '../../lib/effect/errors'
import { __app_url__, __clerk_secret_key__ } from '../../constants'

const clerkClient = createClerkClient({ secretKey: __clerk_secret_key__ })

const requireDeveloperE = (user: { clerkId?: string }) =>
  Effect.gen(function* () {
    if (!user.clerkId) {
      yield* Effect.fail(new ValidationError({ message: 'Forbidden', field: 'user' }))
    }

    const clerkUser = yield* Effect.tryPromise({
      try: () => clerkClient.users.getUser(user.clerkId!),
      catch: (err) =>
        new ClerkApiError({
          message: String(get(err, 'message', err)),
          clerkId: user.clerkId,
        }),
    })

    if (get(clerkUser, 'publicMetadata.is-developer') !== true) {
      yield* Effect.fail(new ValidationError({ message: 'Forbidden', field: 'user' }))
    }
  })

export const googleEventsSettingsRouter = Router()

googleEventsSettingsRouter.get('/accounts', async (req, res) => {
  setLogContext(req as MyRequest, { operation: 'google.accounts_list' })
  const myReq = req as MyRequest
  await handleEffectRoute(
    Effect.gen(function* () {
      const user = yield* extractAuthUser(myReq)
      return yield* listGoogleAccountsE(user.id)
    }),
    res,
    { context: { operation: 'google.accounts_list' } },
  )
})

googleEventsSettingsRouter.patch('/calendars/:calendarId/sync', async (req, res) => {
  const myReq = req as unknown as MyRequest
  setLogContext(myReq, {
    operation: 'google.calendar_sync_update',
    calendar_id: req.params.calendarId,
  })

  const patchOptions: RouteHandleOptions<ConvexLookupError | GoogleNotFoundError | ValidationError> = {
    context: {
      operation: 'google.calendar_sync_update',
      calendar_id: req.params.calendarId,
    },
    resolveError: patchCalendarResolveError,
  }

  await handleEffectRoute(
    Effect.gen(function* () {
      const user = yield* extractAuthUser(myReq)
      const result = yield* patchCalendarSyncE(
        user.id,
        {
          id: user.id,
          clerkId: user.clerkId,
          email: user.email || '',
        },
        req.params.calendarId,
        req.body,
      )

      setLogContext(myReq, {
        target_team_id: result.targetTeamId,
        is_sync_active: result.isSyncActive,
        migrated_future_calendar_tasks: result.migratedFutureCalendarTasks,
      })

      return result
    }),
    res,
    patchOptions,
  )
})

googleEventsSettingsRouter.post('/calendars/:calendarId/resync', async (req, res) => {
  const myReq = req as unknown as MyRequest
  setLogContext(myReq, {
    operation: 'google.calendar_resync',
    calendar_id: req.params.calendarId,
  })

  await handleEffectRoute(
    Effect.gen(function* () {
      const user = yield* extractAuthUser(myReq)
      yield* requireDeveloperE(user)
      return yield* resyncCalendarE(
        {
          id: user.id,
          clerkId: user.clerkId,
          email: user.email || '',
        },
        req.params.calendarId,
      )
    }),
    res,
    {
      context: {
        operation: 'google.calendar_resync',
        calendar_id: req.params.calendarId,
      },
    },
  )
})

const resolveQstashHopError = (error: { _tag?: string; reason?: string }) => {
  if (get(error, '_tag') !== 'WebhookError') {
    return undefined
  }
  const reason = get(error, 'reason')
  if (reason === 'missing_keys') {
    return { status: 403, message: 'Forbidden' }
  }
  if (reason === 'missing_signature') {
    return { status: 401, message: 'Missing signature' }
  }
  return { status: 401, message: 'Invalid signature' }
}

const qstashHopFromRequest = (req: Request) => {
  const signature = get(req.headers, 'upstash-signature') as string | undefined
  const rawBody = get(req as { rawBody?: Buffer }, 'rawBody')
  const body = rawBody ? rawBody.toString('utf-8') : JSON.stringify(req.body)
  return { signature, body }
}

const wantsJsonResponse = (req: Request): boolean => {
  const acceptHeader = req.headers.accept ?? ''
  return includes(acceptHeader, 'application/json') || req.query.format === 'json'
}

const rejectInactiveUser = (req: Request, res: Response, wantsJson: boolean): boolean => {
  const user = (req as unknown as MyRequest).user
  if (!user?.isActive || user?.isBlocked) {
    if (wantsJson) {
      res.status(403).json({ errors: [{ field: 'auth', message: 'Forbidden' }] })
    } else {
      res.status(403).send('Forbidden')
    }
    return true
  }
  return false
}

export const googleCalendarIngressRouter = Router()

googleCalendarIngressRouter.get('/link/:id', (req, res) => {
  const myReq = req as unknown as MyRequest
  const wantsJson = wantsJsonResponse(req)
  const authenticatedUserId = myReq.user?._id ?? myReq.user?.id

  if (!authenticatedUserId || String(authenticatedUserId) !== req.params.id) {
    logger.warn('OAuth link attempt without valid session', {
      requestedId: req.params.id,
      authenticatedUserId: authenticatedUserId ?? null,
    })
    res.status(403).send('Please sign in before linking Google Calendar.')
    return
  }

  if (rejectInactiveUser(req, res, wantsJson)) {
    return
  }

  const orgId = (req.query.orgId as string) || ''
  const teamId = (req.query.teamId as string) || ''

  const safeIdPattern = /^[a-zA-Z0-9_-]*$/
  if (!safeIdPattern.test(orgId) || !safeIdPattern.test(teamId)) {
    res.status(400).send('Invalid orgId or teamId format.')
    return
  }

  const loginHint = (req.query.login_hint as string) || ''
  const exit = Effect.runSyncExit(
    buildConnectedAccountAuthUrl({
      userId: String(authenticatedUserId),
      orgId,
      teamId,
      ...(loginHint ? { loginHint } : {}),
    }),
  )
  if (Exit.isFailure(exit)) {
    logger.error('Google OAuth env not configured for calendar link', {
      error: Cause.squash(exit.cause),
    })
    res.status(503).send('Google Calendar linking is not configured on this server.')
    return
  }

  const authUrl = exit.value
  if (wantsJson) {
    res.status(200).json({ redirectUrl: authUrl })
    return
  }

  res.redirect(authUrl)
})

googleCalendarIngressRouter.get('/callback', async (req, res) => {
  setLogContext(req as unknown as MyRequest, {
    operation: 'calendar.oauth_callback',
  })
  const defectFallbackUrl = `${__app_url__ || '/'}settings/integrations?google=error`
  await handleEffectRedirect(
    oauthCallbackE(req.query.code as string | undefined, req.query.state as string | undefined),
    res,
    {
      defectFallbackUrl,
      context: { operation: 'calendar.oauth_callback' },
    },
  )
})

const stringOrUndefined = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

googleCalendarIngressRouter.post('/complete', async (req, res) => {
  const myReq = req as unknown as MyRequest
  setLogContext(myReq, { operation: 'calendar.link_complete' })
  const authenticatedUserId = myReq.user?._id ?? myReq.user?.id

  if (!authenticatedUserId) {
    res.status(401).json({ errors: [{ field: 'user', message: 'Not authenticated' }] })
    return
  }

  if (rejectInactiveUser(req, res, true)) {
    return
  }

  await handleEffectRoute(
    completeCalendarLinkE(
      String(authenticatedUserId),
      stringOrUndefined(get(req.body, 'code')),
      stringOrUndefined(get(req.body, 'state')),
    ),
    res,
    { context: { operation: 'calendar.link_complete' } },
  )
})

googleCalendarIngressRouter.post('/sync/:calendarId', async (req, res) => {
  setLogContext(req as unknown as MyRequest, {
    operation: 'calendar.webhook_sync',
    calendar_id: req.params.calendarId,
    has_resource_state: !!req.headers['x-goog-resource-state'],
  })
  await handleEffectRouteAlwaysOk(
    webhookCalendarSyncE(
      req.params.calendarId,
      req.headers['x-goog-resource-state'] as string | undefined,
      req.headers['x-goog-resource-id'] as string | undefined,
      req.headers['x-goog-channel-id'] as string | undefined,
    ),
    res,
    {
      operation: 'calendar.webhook_sync',
      calendar_id: req.params.calendarId,
    },
  )
})

googleCalendarIngressRouter.post('/qstash/events/sync', async (req, res) => {
  setLogContext(req as MyRequest, {
    operation: 'calendar.qstash_event_sync',
    has_event_id: !!req.body?.eventId,
    has_calendar_id: !!req.body?.calendarId,
    has_user_id: !!req.body?.userId,
  })
  await handleEffectRoute(qstashEventSyncE(req.body, qstashHopFromRequest(req)), res, {
    context: {
      operation: 'calendar.qstash_event_sync',
      body: req.body,
    },
    resolveError: resolveQstashHopError,
  })
})

googleCalendarIngressRouter.post('/qstash/events', async (req, res) => {
  setLogContext(req as unknown as MyRequest, {
    operation: 'calendar.qstash_events',
    has_webhook_resource_id: !!req.body?.webhookResourceId,
    has_user_id: !!req.body?.userId,
    has_sync_token: !!req.body?.nextSyncToken,
    has_page_token: !!req.body?.nextPageToken,
  })
  await handleEffectRoute(qstashEventsBulkE(req.body, qstashHopFromRequest(req)), res, {
    context: {
      operation: 'calendar.qstash_events',
      body: req.body,
    },
    resolveError: resolveQstashHopError,
  })
})

export default googleEventsSettingsRouter
