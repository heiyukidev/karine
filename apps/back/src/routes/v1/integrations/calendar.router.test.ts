import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Effect } from 'effect'
import { find, get } from 'lodash'
import { ConvexLookupError, WebhookError } from '../../../lib/effect/errors'

const { mockQstashEventSyncE, mockQstashEventsBulkE, mockWebhookCalendarSyncE } = vi.hoisted(() => ({
  mockQstashEventSyncE: vi.fn(),
  mockQstashEventsBulkE: vi.fn(),
  mockWebhookCalendarSyncE: vi.fn(),
}))

vi.mock('express', () => ({
  Router: () => ({
    get: vi.fn(),
    patch: vi.fn(),
    post: vi.fn(),
  }),
}))

vi.mock('../../../constants', () => ({
  __google_client_id__: 'test-client-id',
  __google_client_secret__: 'test-client-secret',
  __google_redirect_url__: 'https://api.example.com',
  __app_url__: 'https://app.example.com',
  __clerk_secret_key__: 'test-key',
}))

vi.mock('@clerk/backend', () => ({
  createClerkClient: vi.fn(() => ({
    users: { getUser: vi.fn() },
  })),
}))

vi.mock('../../../modules/logger', () => ({
  default: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}))

vi.mock('../../../modules/request-log-context', () => ({
  setLogContext: vi.fn(),
}))

vi.mock('../../../lib/effect/pipelines/google-events-ingress', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/effect/pipelines/google-events-ingress')>()
  return {
    ...actual,
    createOrUpdateGoogleEventAccountE: vi.fn(),
  }
})

vi.mock('../../../lib/effect/pipelines/google-events-webhooks', () => ({
  watchGoogleCalendarE: vi.fn(),
}))

vi.mock('../../../lib/effect/pipelines/google-api', () => ({
  getEventByIdE: vi.fn(),
}))

vi.mock('../../../lib/effect/pipelines/google-sync-db', () => ({
  syncWithDBE: vi.fn(),
}))

vi.mock('../../../lib/effect/pipelines/google-sync-events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/effect/pipelines/google-sync-events')>()
  return {
    ...actual,
    syncEventsWithGoogleEventE: vi.fn(),
  }
})

vi.mock('../../../lib/effect/pipelines/google-events-intake', () => ({
  qstashEventSyncE: mockQstashEventSyncE,
  qstashEventsBulkE: mockQstashEventsBulkE,
  webhookCalendarSyncE: mockWebhookCalendarSyncE,
}))

vi.mock('../../../lib/effect/express', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/effect/express')>()
  return {
    ...actual,
    handleEffectRedirect: vi.fn(),
  }
})

vi.mock('../../../lib/effect/layers', async () => {
  const { Effect, Layer } = await import('effect')
  const { QStashService } = await import('../../../lib/effect/services/QStashService.js')
  const { GoogleBackgroundSync } = await import('../../../lib/effect/services/GoogleBackgroundSync.js')
  const { WebhookError } = await import('../../../lib/effect/errors.js')
  return {
    MainLive: Layer.mergeAll(
      Layer.succeed(QStashService, {
        publishSyncEvent: () => Effect.succeed(void 0),
        publishSyncWithNextToken: () => Effect.succeed(void 0),
        verifySignature: ({ signature }: { signature: string; body: string }) => {
          if (signature === 'missing_keys') {
            return Effect.fail(new WebhookError({ reason: 'missing_keys' }))
          }
          if (signature === 'valid-sig') {
            return Effect.succeed(void 0)
          }
          return Effect.fail(new WebhookError({ reason: 'invalid_signature' }))
        },
      }),
      Layer.succeed(GoogleBackgroundSync, {
        requestWatch: () => Effect.void,
        requestEventSync: () => Effect.void,
      }),
    ),
  }
})

vi.mock('../../../modules/convex', () => ({
  convexUsers: { getById: vi.fn() },
  convexGoogleCalendars: { findByWebhookIds: vi.fn() },
}))

vi.mock('../../../modules/posthog', () => ({
  captureDomainEvent: vi.fn(),
}))

import * as constants from '../../../constants'
import { googleCalendarIngressRouter } from '../googleEvents.router'

const getMock = (googleCalendarIngressRouter as unknown as { get: ReturnType<typeof vi.fn> }).get
const postMock = (googleCalendarIngressRouter as unknown as { post: ReturnType<typeof vi.fn> }).post

const linkHandler = find(getMock.mock.calls, (c) => c[0] === '/link/:id')?.[1] as
  | undefined
  | ((req: unknown, res: unknown) => void)

const qstashEventSyncHandler = get(
  find(postMock.mock.calls, (c) => c[0] === '/qstash/events/sync'),
  '1',
) as undefined | ((req: unknown, res: unknown) => Promise<void>)

const qstashEventsBulkHandler = get(
  find(postMock.mock.calls, (c) => c[0] === '/qstash/events'),
  '1',
) as undefined | ((req: unknown, res: unknown) => Promise<void>)

const webhookSyncHandler = get(
  find(postMock.mock.calls, (c) => c[0] === '/sync/:calendarId'),
  '1',
) as undefined | ((req: unknown, res: unknown) => Promise<void>)

const activeUser = {
  _id: 'user_1',
  isActive: true,
  isBlocked: false,
}

const makeRes = () => {
  const jsonFn = vi.fn()
  const redirectFn = vi.fn()
  const sendFn = vi.fn()
  const endFn = vi.fn()
  const statusFn = vi.fn().mockReturnValue({ json: jsonFn, send: sendFn, end: endFn })
  return {
    status: statusFn,
    json: jsonFn,
    redirect: redirectFn,
    send: sendFn,
    end: endFn,
    _json: jsonFn,
    _redirect: redirectFn,
    _status: statusFn,
    _send: sendFn,
    _end: endFn,
  }
}

describe('calendar.router /link/:id', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns 403 without authenticated user', () => {
    expect(linkHandler).toBeDefined()
    const res = makeRes()
    linkHandler!({ params: { id: 'user_1' }, query: {}, headers: {}, user: undefined }, res)
    expect(res._status).toHaveBeenCalledWith(403)
    expect(res._send).toHaveBeenCalledWith('Please sign in before linking Google Calendar.')
  })

  it('returns 403 when authenticated user id does not match path id', () => {
    const res = makeRes()
    linkHandler!({ params: { id: 'user_1' }, query: {}, headers: {}, user: { _id: 'user_2' } }, res)
    expect(res._status).toHaveBeenCalledWith(403)
  })

  it('returns 403 for blocked user', () => {
    const res = makeRes()
    linkHandler!(
      {
        params: { id: 'user_1' },
        query: { orgId: 'org_1', teamId: 'team_1', format: 'json' },
        headers: {},
        user: { ...activeUser, isBlocked: true },
      },
      res,
    )
    expect(res._status).toHaveBeenCalledWith(403)
    expect(res._json).toHaveBeenCalledWith({ errors: [{ field: 'auth', message: 'Forbidden' }] })
    expect(res._redirect).not.toHaveBeenCalled()
  })

  it('returns 403 for inactive user', () => {
    const res = makeRes()
    linkHandler!(
      {
        params: { id: 'user_1' },
        query: { orgId: 'org_1', teamId: 'team_1' },
        headers: { accept: 'text/html' },
        user: { ...activeUser, isActive: false },
      },
      res,
    )
    expect(res._status).toHaveBeenCalledWith(403)
    expect(res._send).toHaveBeenCalledWith('Forbidden')
    expect(res._redirect).not.toHaveBeenCalled()
  })

  it('redirects for legacy browser navigation', () => {
    const res = makeRes()
    linkHandler!(
      {
        params: { id: 'user_1' },
        query: { orgId: 'org_1', teamId: 'team_1' },
        headers: { accept: 'text/html' },
        user: activeUser,
      },
      res,
    )
    expect(res._redirect).toHaveBeenCalledWith(expect.stringContaining('https://accounts.google.com/o/oauth2/v2/auth'))
    expect(res._json).not.toHaveBeenCalled()
  })

  it('returns JSON redirectUrl when format=json', () => {
    const res = makeRes()
    linkHandler!(
      {
        params: { id: 'user_1' },
        query: { orgId: 'org_1', teamId: 'team_1', format: 'json' },
        headers: {},
        user: activeUser,
      },
      res,
    )
    expect(res._status).toHaveBeenCalledWith(200)
    expect(res._json).toHaveBeenCalledWith({
      redirectUrl: expect.stringContaining('https://accounts.google.com/o/oauth2/v2/auth'),
    })
    expect(res._redirect).not.toHaveBeenCalled()
  })

  it('returns JSON redirectUrl when Accept includes application/json', () => {
    const res = makeRes()
    linkHandler!(
      {
        params: { id: 'user_1' },
        query: { orgId: 'org_1', teamId: 'team_1' },
        headers: { accept: 'application/json' },
        user: activeUser,
      },
      res,
    )
    expect(res._status).toHaveBeenCalledWith(200)
    expect(res._json).toHaveBeenCalledWith({
      redirectUrl: expect.stringContaining('https://accounts.google.com/o/oauth2/v2/auth'),
    })
    expect(res._redirect).not.toHaveBeenCalled()
  })

  it('returns 503 when Google OAuth env is missing', () => {
    const originalClientId = constants.__google_client_id__
    const originalRedirect = constants.__google_redirect_url__
    ;(constants as { __google_client_id__: string | undefined }).__google_client_id__ = undefined
    ;(constants as { __google_redirect_url__: string | undefined }).__google_redirect_url__ = undefined
    try {
      const res = makeRes()
      linkHandler!(
        {
          params: { id: 'user_1' },
          query: { orgId: 'org_1', teamId: 'team_1' },
          headers: { accept: 'text/html' },
          user: activeUser,
        },
        res,
      )
      expect(res._status).toHaveBeenCalledWith(503)
      expect(res._send).toHaveBeenCalledWith('Google Calendar linking is not configured on this server.')
      expect(res._redirect).not.toHaveBeenCalled()
    } finally {
      ;(constants as { __google_client_id__: string | undefined }).__google_client_id__ = originalClientId
      ;(constants as { __google_redirect_url__: string | undefined }).__google_redirect_url__ = originalRedirect
    }
  })
})

describe('calendar.router QStash hop status', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns 401 Missing signature when the hop fails missing_signature', async () => {
    expect(qstashEventSyncHandler).toBeDefined()
    mockQstashEventSyncE.mockReturnValue(Effect.fail(new WebhookError({ reason: 'missing_signature' })))
    const res = makeRes()
    await qstashEventSyncHandler!({ body: { eventId: 'ev_1' }, headers: {} }, res)
    expect(res._status).toHaveBeenCalledWith(401)
    expect(res._json).toHaveBeenCalledWith({ errors: [{ field: 'webhook', message: 'Missing signature' }] })
  })

  it('returns 403 Forbidden when the hop fails missing_keys', async () => {
    mockQstashEventSyncE.mockReturnValue(Effect.fail(new WebhookError({ reason: 'missing_keys' })))
    const res = makeRes()
    await qstashEventSyncHandler!({ body: { eventId: 'ev_1' }, headers: {} }, res)
    expect(res._status).toHaveBeenCalledWith(403)
    expect(res._json).toHaveBeenCalledWith({ errors: [{ field: 'webhook', message: 'Forbidden' }] })
  })

  it('returns 401 Invalid signature when the hop fails with another WebhookError', async () => {
    mockQstashEventSyncE.mockReturnValue(Effect.fail(new WebhookError({ reason: 'invalid_signature' })))
    const res = makeRes()
    await qstashEventSyncHandler!({ body: { eventId: 'ev_1' }, headers: {} }, res)
    expect(res._status).toHaveBeenCalledWith(401)
    expect(res._json).toHaveBeenCalledWith({ errors: [{ field: 'webhook', message: 'Invalid signature' }] })
  })

  it('returns 503 when qstash event-sync work fails with ConvexLookupError', async () => {
    expect(qstashEventSyncHandler).toBeDefined()
    mockQstashEventSyncE.mockReturnValue(
      Effect.fail(
        new ConvexLookupError({
          operation: 'users.getById',
          entityId: 'user_1',
          message: 'unavailable',
        }),
      ),
    )
    const res = makeRes()
    await qstashEventSyncHandler!({ body: { eventId: 'ev_1' }, headers: {} }, res)
    expect(res._status).toHaveBeenCalledWith(503)
  })

  it('returns 2xx when qstash event-sync work succeeds with void', async () => {
    expect(qstashEventSyncHandler).toBeDefined()
    mockQstashEventSyncE.mockReturnValue(Effect.void)
    const res = makeRes()
    await qstashEventSyncHandler!({ body: { eventId: 'ev_1' }, headers: {} }, res)
    const status = get(res._status.mock.calls, '0.0')
    expect(status).toBeGreaterThanOrEqual(200)
    expect(status).toBeLessThan(300)
  })

  it('returns non-2xx when qstash bulk work fails with ConvexLookupError', async () => {
    expect(qstashEventsBulkHandler).toBeDefined()
    mockQstashEventsBulkE.mockReturnValue(
      Effect.fail(
        new ConvexLookupError({
          operation: 'googleCalendars.findByWebhookIds',
          entityId: 'wh_1',
          message: 'unavailable',
        }),
      ),
    )
    const res = makeRes()
    await qstashEventsBulkHandler!({ body: { userId: 'user_1' }, headers: {} }, res)
    const status = get(res._status.mock.calls, '0.0')
    expect([502, 503]).toContain(status)
  })
})

describe('calendar.router Google webhook AlwaysOk', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns 200 ok when webhook calendar sync fails', async () => {
    expect(webhookSyncHandler).toBeDefined()
    mockWebhookCalendarSyncE.mockReturnValue(
      Effect.fail(
        new ConvexLookupError({
          operation: 'googleCalendars.findByWebhookIds',
          entityId: 'cal_1',
          message: 'unavailable',
        }),
      ),
    )
    const res = makeRes()
    await webhookSyncHandler!({ params: { calendarId: 'cal_1' }, headers: { 'x-goog-resource-state': 'exists' } }, res)
    expect(res._status).toHaveBeenCalledWith(200)
    expect(res._send).toHaveBeenCalledWith('ok')
  })
})
