import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Effect, Layer } from 'effect'
import { map } from 'lodash'
import { GoogleCalendarApi } from '../services/GoogleCalendarApi'
import { GoogleAuthService } from '../services/GoogleAuthService'
import { GoogleGoneError, GoogleNotFoundError, GoogleRateLimitError } from '../errors'
import { getEventsE, getEventByIdE, primeSyncTokenE } from './google-api'

vi.mock('../../../modules/convex', () => ({
  convexGoogleCalendars: {
    update: vi.fn(),
  },
}))

vi.mock('../../../modules/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import { convexGoogleCalendars } from '../../../modules/convex'

const mockAccount = {
  _id: 'acc_1',
  userId: 'user_1',
  accountEmail: 'a@b.com',
  refresh_token: 'tok',
  scope: 'calendar',
  googleAccountId: 'acc_1',
} as any

const mockCalendar = {
  _id: 'cal_1',
  userId: 'user_1',
  googleAccountId: 'acc_1',
  calendarId: 'primary',
  calendarName: 'Primary',
  syncToken: '',
  webhookResourceId: 'wh_1',
  webhookChannelId: 'ch_1',
  webhookExpiration: '',
  isSyncActive: true,
} as any

const TestGoogleAuthService = Layer.succeed(GoogleAuthService, {
  getAccessToken: () => Effect.succeed('test-token'),
  exchangeCode: () => Effect.succeed({ refreshToken: 'rt', scope: 's' }),
  getUserInfo: () => Effect.succeed({ email: 'test@test.com' }),
})

const defaultCalendarApi = {
  getEvents: () =>
    Effect.succeed({
      events: [],
      nextSyncToken: undefined,
      nextPageToken: undefined,
    }),
  getEventById: () => Effect.succeed(null),
  watchCalendar: () => Effect.succeed({ resourceId: 'r', expiration: 'e' }),
  stopChannel: () => Effect.succeed(void 0),
  listCalendars: () => Effect.succeed([]),
  getInstances: () => Effect.succeed([]),
}

const makeTestGoogleCalendarApi = (overrides: Record<string, any> = {}) =>
  Layer.succeed(GoogleCalendarApi, {
    ...defaultCalendarApi,
    ...overrides,
  } as any)

const runServices = <A, E>(
  calendarLayer: Layer.Layer<GoogleCalendarApi, never, never>,
  eff: Effect.Effect<A, E, GoogleCalendarApi | GoogleAuthService>,
) => Effect.runPromise(Effect.provide(eff, Layer.mergeAll(TestGoogleAuthService, calendarLayer)))

describe('google-api pipelines', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(convexGoogleCalendars.update).mockResolvedValue(undefined as any)
  })

  describe('getEventsE', () => {
    it('returns sorted events with sync and page tokens', async () => {
      const evLater = {
        id: 'late',
        status: 'confirmed',
        summary: 'late',
        start: { dateTime: '2025-06-03T15:00:00.000Z' },
        end: { dateTime: '2025-06-03T16:00:00.000Z' },
      } as any
      const evEarlier = {
        id: 'early',
        status: 'confirmed',
        summary: 'early',
        start: { dateTime: '2025-06-03T09:00:00.000Z' },
        end: { dateTime: '2025-06-03T10:00:00.000Z' },
      } as any
      const layer = makeTestGoogleCalendarApi({
        getEvents: () =>
          Effect.succeed({
            events: [evLater, evEarlier],
            nextSyncToken: 'next-sync',
            nextPageToken: 'page-2',
          }),
      })

      const result = await runServices(layer, getEventsE(mockAccount, mockCalendar, 'st', undefined))

      expect(result.nextSyncToken).toBe('next-sync')
      expect(result.nextPageToken).toBe('page-2')
      expect(result.events.map((e) => e.id)).toEqual(['early', 'late'])
      expect(map(result.events, 'startUnix').every((n) => typeof n === 'number')).toBe(true)
    })

    it('on 410 Gone clears sync token and returns empty', { timeout: 15_000 }, async () => {
      const layer = makeTestGoogleCalendarApi({
        getEvents: () =>
          Effect.fail(
            new GoogleGoneError({
              calendarId: mockCalendar.calendarId,
              syncToken: 'gone',
            }),
          ),
      })

      const result = await runServices(layer, getEventsE(mockAccount, mockCalendar, 'st', undefined))

      expect(result).toEqual({
        events: [],
        nextSyncToken: undefined,
        nextPageToken: undefined,
      })
      expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
        id: mockCalendar._id,
        syncToken: '',
      })
    })

    it('retries on GoogleRateLimitError before succeeding', { timeout: 15_000 }, async () => {
      const eventStub = {
        id: 'a',
        status: 'confirmed',
        summary: 'a',
        start: { dateTime: '2025-01-01T10:00:00.000Z' },
        end: { dateTime: '2025-01-01T11:00:00.000Z' },
      } as any

      const getEventsInner = vi
        .fn()
        .mockImplementationOnce(() => Effect.fail(new GoogleRateLimitError({ calendarId: mockCalendar.calendarId })))
        .mockImplementationOnce(() =>
          Effect.succeed({
            events: [eventStub],
            nextSyncToken: 'tok',
            nextPageToken: undefined,
          }),
        )

      const layer = makeTestGoogleCalendarApi({
        getEvents: () =>
          Effect.gen(function* () {
            return yield* getEventsInner()
          }),
      })

      const result = await runServices(layer, getEventsE(mockAccount, mockCalendar, '', undefined))

      expect(getEventsInner).toHaveBeenCalledTimes(2)
      expect(result.events.map((e) => e.id)).toEqual(['a'])
      expect(result.nextSyncToken).toBe('tok')
    })
  })

  describe('getEventByIdE', () => {
    it('returns event on success', async () => {
      const eventData = {
        id: 'evt_1',
        status: 'confirmed',
        summary: 'Meeting',
      } as any

      const layer = makeTestGoogleCalendarApi({
        getEventById: () => Effect.succeed(eventData),
      })

      const result = await runServices(layer, getEventByIdE('evt_1', 'primary', mockAccount))

      expect(result).toEqual(eventData)
    })

    it('returns null on GoogleNotFoundError (404)', async () => {
      const layer = makeTestGoogleCalendarApi({
        getEventById: () =>
          Effect.fail(
            new GoogleNotFoundError({
              resourceId: 'evt_missing',
              calendarId: 'primary',
            }),
          ),
      })

      const result = await runServices(layer, getEventByIdE('evt_missing', 'primary', mockAccount))

      expect(result).toBeNull()
    })

    it('returns cancelled stub on GoogleGoneError (410)', async () => {
      const layer = makeTestGoogleCalendarApi({
        getEventById: () => Effect.fail(new GoogleGoneError({ calendarId: 'primary', syncToken: 'x' })),
      })

      const result = await runServices(layer, getEventByIdE('goneEvt', 'primary', mockAccount))

      expect(result).toMatchObject({ id: 'goneEvt', status: 'cancelled' })
    })
  })

  describe('primeSyncTokenE', () => {
    it('saves sync token after a single page', async () => {
      const layer = makeTestGoogleCalendarApi({
        getEvents: () =>
          Effect.succeed({
            events: [],
            nextSyncToken: 'final-sync-after-one-page-token',
            nextPageToken: undefined,
          }),
      })

      await runServices(layer, primeSyncTokenE(mockAccount, mockCalendar))

      expect(convexGoogleCalendars.update).toHaveBeenCalledTimes(1)
      expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
        id: mockCalendar._id,
        syncToken: 'final-sync-after-one-page-token',
      })
    })

    it('pages through and persists the final sync token', async () => {
      let getEventsCalls = 0
      const layer = makeTestGoogleCalendarApi({
        getEvents: (_params: any) => {
          getEventsCalls += 1
          if (getEventsCalls === 1) {
            return Effect.succeed({
              events: [],
              nextSyncToken: 'intermediate',
              nextPageToken: 'cursor_next',
            })
          }
          return Effect.succeed({
            events: [],
            nextSyncToken: 'final-multi-page-sync-token',
            nextPageToken: undefined,
          })
        },
      })

      await runServices(layer, primeSyncTokenE(mockAccount, mockCalendar))

      expect(getEventsCalls).toBe(2)
      expect(convexGoogleCalendars.update).toHaveBeenCalledTimes(1)
      expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
        id: mockCalendar._id,
        syncToken: 'final-multi-page-sync-token',
      })
    })
  })
})
