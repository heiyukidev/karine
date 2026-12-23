import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Effect } from 'effect'
import type { MyRequest } from '../../types'
import {
  ConvexLookupError,
  GoogleAuthError,
  GoogleNotFoundError,
  GoogleRateLimitError,
  QStashPublishError,
  ValidationError,
} from './errors'
import { extractAuthUser, handleEffectRoute, handleEffectRouteAlwaysOk } from './express'

vi.mock('./layers', async () => {
  const effectMod = await import('effect')
  const services = await import('./services/GoogleCalendarApi.js')
  const authSvc = await import('./services/GoogleAuthService.js')
  const convexSvc = await import('./services/ConvexService.js')
  const qstashSvc = await import('./services/QStashService.js')
  const bgSvc = await import('./services/GoogleBackgroundSync.js')

  const calendarStub = {
    getEvents: () =>
      effectMod.Effect.succeed({
        events: [],
        nextSyncToken: undefined,
        nextPageToken: undefined,
      }),
    getEventById: () => effectMod.Effect.succeed(null),
    watchCalendar: () => effectMod.Effect.succeed({ resourceId: 'r', expiration: 'e' }),
    stopChannel: () => effectMod.Effect.succeed(void 0),
    listCalendars: () => effectMod.Effect.succeed([]),
    getInstances: () => effectMod.Effect.succeed([]),
  }

  return {
    MainLive: effectMod.Layer.mergeAll(
      effectMod.Layer.succeed(services.GoogleCalendarApi, calendarStub as any),
      effectMod.Layer.succeed(authSvc.GoogleAuthService, {
        getAccessToken: () => effectMod.Effect.succeed('tok'),
        exchangeCode: () => effectMod.Effect.succeed({ refreshToken: 'r', scope: 's' }),
        getUserInfo: () => effectMod.Effect.succeed({ email: 'e@e.com' }),
      } as any),
      effectMod.Layer.succeed(convexSvc.ConvexService, {
        query: () => effectMod.Effect.succeed(null),
        mutation: () => effectMod.Effect.succeed(null),
      } as any),
      effectMod.Layer.succeed(qstashSvc.QStashService, {
        publishSyncEvent: () => effectMod.Effect.succeed(void 0),
        publishSyncWithNextToken: () => effectMod.Effect.succeed(void 0),
        verifySignature: () => effectMod.Effect.succeed(void 0),
      } as any),
      effectMod.Layer.succeed(bgSvc.GoogleBackgroundSync, {
        requestWatch: () => effectMod.Effect.void,
        requestEventSync: () => effectMod.Effect.void,
      } as any),
    ),
  }
})

vi.mock('../../modules/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

const createMockRes = () => {
  const res: any = {
    headersSent: false,
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
    end: vi.fn().mockReturnThis(),
    redirect: vi.fn().mockReturnThis(),
  }
  return res
}

describe('express adapter', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('extractAuthUser', () => {
    it('returns user when req.user exists', async () => {
      const user = {
        _id: 'm1',
        id: 'u1',
        firstName: 'A',
        lastName: 'B',
        email: 'a@b.com',
        isActive: true,
        isBlocked: false,
        isEmailValid: true,
        isAgreeingToTermsOfService: true,
      }
      const req = { user } as MyRequest
      const result = await Effect.runPromise(extractAuthUser(req))
      expect(result).toBe(user)
    })

    it('returns ValidationError when req.user is missing', async () => {
      const req = {} as MyRequest
      const exit = await Effect.runPromiseExit(extractAuthUser(req))
      expect(exit._tag).toBe('Failure')
    })
  })

  describe('handleEffectRoute', () => {
    it('returns 200 with JSON body on success with data', async () => {
      const res = createMockRes()
      await handleEffectRoute(Effect.succeed({ data: 'ok' }), res)
      expect(res.status).toHaveBeenCalledWith(200)
      expect(res.json).toHaveBeenCalledWith({ data: 'ok' })
    })

    it('returns 204 when success value is null', async () => {
      const res = createMockRes()
      await handleEffectRoute(Effect.succeed(null), res)
      expect(res.status).toHaveBeenCalledWith(204)
      expect(res.end).toHaveBeenCalled()
    })

    it('returns 401 for GoogleAuthError', async () => {
      const res = createMockRes()
      await handleEffectRoute(Effect.fail(new GoogleAuthError({ message: 'bad token' })), res)
      expect(res.status).toHaveBeenCalledWith(401)
      expect(res.json).toHaveBeenCalledWith({
        errors: [{ field: 'user', message: 'bad token' }],
      })
    })

    it('returns 404 for GoogleNotFoundError', async () => {
      const res = createMockRes()
      await handleEffectRoute(Effect.fail(new GoogleNotFoundError({ resourceId: 'r1' })), res)
      expect(res.status).toHaveBeenCalledWith(404)
      expect(res.json).toHaveBeenCalledWith({
        errors: [{ field: 'calendar', message: '' }],
      })
    })

    it('returns 429 for GoogleRateLimitError', async () => {
      const res = createMockRes()
      await handleEffectRoute(Effect.fail(new GoogleRateLimitError({ retryAfter: 2 })), res)
      expect(res.status).toHaveBeenCalledWith(429)
      expect(res.json).toHaveBeenCalledWith({
        errors: [{ field: 'server', message: '' }],
      })
    })

    it('returns 400 for ValidationError', async () => {
      const res = createMockRes()
      await handleEffectRoute(Effect.fail(new ValidationError({ message: 'invalid', field: 'body' })), res)
      expect(res.status).toHaveBeenCalledWith(400)
      expect(res.json).toHaveBeenCalledWith({
        errors: [{ field: 'body', message: 'invalid' }],
      })
    })

    it('returns 503 for ConvexLookupError', async () => {
      const res = createMockRes()
      await handleEffectRoute(
        Effect.fail(
          new ConvexLookupError({
            operation: 'test',
            entityId: 'e',
            message: 'down',
          }),
        ),
        res,
      )
      expect(res.status).toHaveBeenCalledWith(503)
      expect(res.json).toHaveBeenCalledWith({
        errors: [{ field: 'server', message: 'down' }],
      })
    })

    it('returns 502 for QStashPublishError', async () => {
      const res = createMockRes()
      await handleEffectRoute(Effect.fail(new QStashPublishError({ queue: 'q', message: 'publish failed' })), res)
      expect(res.status).toHaveBeenCalledWith(502)
      expect(res.json).toHaveBeenCalledWith({
        errors: [{ field: 'server', message: 'publish failed' }],
      })
    })
  })

  describe('handleEffectRouteAlwaysOk', () => {
    it('returns 200 ok on success', async () => {
      const res = createMockRes()
      await handleEffectRouteAlwaysOk(Effect.succeed(void 0), res)
      expect(res.status).toHaveBeenCalledWith(200)
      expect(res.send).toHaveBeenCalledWith('ok')
    })

    it('still returns 200 ok on failure', async () => {
      const res = createMockRes()
      await handleEffectRouteAlwaysOk(Effect.fail(new GoogleAuthError({ message: 'ignored' })), res)
      expect(res.status).toHaveBeenCalledWith(200)
      expect(res.send).toHaveBeenCalledWith('ok')
    })
  })
})
