import { beforeEach, describe, expect, it, vi } from 'vitest'
import { assign } from 'lodash'
import { Effect, Layer } from 'effect'
import { GoogleCalendarApi } from '../lib/effect/services/GoogleCalendarApi'
import { GoogleAuthService } from '../lib/effect/services/GoogleAuthService'
import { QStashService } from '../lib/effect/services/QStashService'
import { ConvexService } from '../lib/effect/services/ConvexService'
import { GoogleGoneError } from '../lib/effect/errors'
import { getEventsE, primeSyncTokenE } from '../lib/effect/pipelines/google-api'
import { syncEventsWithGoogleEventE } from '../lib/effect/pipelines/google-sync-events'

vi.mock('./convex', () => ({
  convexGoogleCalendars: {
    update: vi.fn(),
  },
}))

vi.mock('./logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import { convexGoogleCalendars } from './convex'

const mockAccount = {
  _id: 'acc_1',
  userId: 'user_1',
  accountEmail: 'a@b.com',
  refresh_token: 'tok',
  scope: 'calendar',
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

const mockSyncUser = {
  _id: 'user_1',
  id: 'user_1',
  clerkId: 'clerk_1',
  email: 'a@b.com',
}

const publishedEvents: {
  eventId: string
  calendarId: string
  userId: string
  googleCalendarId?: string
}[] = []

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
  Layer.succeed(GoogleCalendarApi, assign({}, defaultCalendarApi, overrides) as any)

const TestQStashService = Layer.succeed(QStashService, {
  publishSyncEvent: (params) => {
    publishedEvents.push(params)
    return Effect.succeed(void 0)
  },
  publishSyncWithNextToken: () => Effect.succeed(void 0),
  verifySignature: () => Effect.succeed(void 0),
})

const runPrime = <A, E>(
  calendarLayer: Layer.Layer<GoogleCalendarApi, never, never>,
  eff: Effect.Effect<A, E, GoogleCalendarApi | GoogleAuthService>,
) => Effect.runPromise(Effect.provide(eff, Layer.mergeAll(TestGoogleAuthService, calendarLayer)))

const runSync = <A, E>(
  calendarLayer: Layer.Layer<GoogleCalendarApi, never, never>,
  eff: Effect.Effect<A, E, GoogleCalendarApi | GoogleAuthService | ConvexService | QStashService>,
) =>
  Effect.runPromise(
    Effect.provide(
      eff,
      Layer.mergeAll(
        TestGoogleAuthService,
        calendarLayer,
        TestQStashService,
        Layer.succeed(ConvexService, {
          query: () => Effect.succeed(null as never),
          mutation: () => Effect.succeed(null as never),
        } as any),
      ),
    ),
  )

describe('primeSyncTokenE', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    publishedEvents.length = 0
    vi.mocked(convexGoogleCalendars.update).mockResolvedValue(undefined as any)
  })

  it('pages through events and saves the final sync token', async () => {
    let getEventsCalls = 0
    const layer = makeTestGoogleCalendarApi({
      getEvents: () => {
        getEventsCalls += 1
        if (getEventsCalls === 1) {
          return Effect.succeed({
            events: [
              {
                id: 'e1',
                start: { dateTime: '2025-01-01T00:00:00Z' },
                end: { dateTime: '2025-01-01T01:00:00Z' },
              },
            ],
            nextSyncToken: undefined,
            nextPageToken: 'page2',
          })
        }
        return Effect.succeed({
          events: [],
          nextSyncToken: 'final_token_abc',
          nextPageToken: undefined,
        })
      },
    })

    await runPrime(layer, primeSyncTokenE(mockAccount, mockCalendar))

    expect(getEventsCalls).toBe(2)
    expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
      id: 'cal_1',
      syncToken: 'final_token_abc',
    })
  })

  it('handles single-page calendar', async () => {
    const layer = makeTestGoogleCalendarApi({
      getEvents: () =>
        Effect.succeed({
          events: [
            {
              id: 'e1',
              start: { dateTime: '2025-01-01T00:00:00Z' },
              end: { dateTime: '2025-01-01T01:00:00Z' },
            },
          ],
          nextSyncToken: 'single_page_token',
          nextPageToken: undefined,
        }),
    })

    await runPrime(layer, primeSyncTokenE(mockAccount, mockCalendar))

    expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
      id: 'cal_1',
      syncToken: 'single_page_token',
    })
  })

  it('handles empty calendar without saving a token', async () => {
    const layer = makeTestGoogleCalendarApi({
      getEvents: () =>
        Effect.succeed({
          events: [],
          nextSyncToken: undefined,
          nextPageToken: undefined,
        }),
    })

    await runPrime(layer, primeSyncTokenE(mockAccount, mockCalendar))

    expect(convexGoogleCalendars.update).not.toHaveBeenCalled()
  })
})

describe('syncEventsWithGoogleEventE — empty token priming', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    publishedEvents.length = 0
    vi.mocked(convexGoogleCalendars.update).mockResolvedValue(undefined as any)
  })

  it('primes sync token when syncToken is empty and no pageToken', async () => {
    const layer = makeTestGoogleCalendarApi({
      getEvents: () =>
        Effect.succeed({
          events: [
            {
              id: 'e1',
              start: { dateTime: '2025-06-01T00:00:00Z' },
              end: { dateTime: '2025-06-01T01:00:00Z' },
            },
          ],
          nextSyncToken: 'primed_token',
          nextPageToken: undefined,
        }),
    })

    await runSync(layer, syncEventsWithGoogleEventE(mockSyncUser, mockAccount, mockCalendar, ''))

    expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
      id: 'cal_1',
      syncToken: 'primed_token',
    })
    expect(publishedEvents).toHaveLength(0)
  })

  it('does not publish any sync events for individual events during prime', async () => {
    const layer = makeTestGoogleCalendarApi({
      getEvents: () =>
        Effect.succeed({
          events: [
            {
              id: 'e1',
              start: { dateTime: '2025-01-01T00:00:00Z' },
              end: { dateTime: '2025-01-01T01:00:00Z' },
            },
            {
              id: 'e2',
              start: { dateTime: '2025-01-02T00:00:00Z' },
              end: { dateTime: '2025-01-02T01:00:00Z' },
            },
          ],
          nextSyncToken: 'token_xyz',
          nextPageToken: undefined,
        }),
    })

    await runSync(layer, syncEventsWithGoogleEventE(mockSyncUser, mockAccount, mockCalendar, ''))

    expect(publishedEvents).toHaveLength(0)
  })

  it('does normal sync when syncToken is present', async () => {
    const layer = makeTestGoogleCalendarApi({
      getEvents: () =>
        Effect.succeed({
          events: [
            {
              id: 'e1',
              start: { dateTime: '2025-06-01T00:00:00Z' },
              end: { dateTime: '2025-06-01T01:00:00Z' },
            },
          ],
          nextSyncToken: 'new_token',
          nextPageToken: undefined,
        }),
    })

    await runSync(layer, syncEventsWithGoogleEventE(mockSyncUser, mockAccount, mockCalendar, 'existing_token'))

    expect(publishedEvents).toEqual([
      {
        eventId: 'e1',
        calendarId: 'primary',
        userId: 'user_1',
        googleCalendarId: 'cal_1',
      },
    ])
    expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
      id: 'cal_1',
      syncToken: 'new_token',
    })
  })
})

describe('getEventsE — 410 sync token expired', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(convexGoogleCalendars.update).mockResolvedValue(undefined as any)
  })

  it('clears sync token and returns empty on 410 without retrying', async () => {
    let getEventsCalls = 0
    const layer = makeTestGoogleCalendarApi({
      getEvents: () => {
        getEventsCalls += 1
        return Effect.fail(
          new GoogleGoneError({
            calendarId: mockCalendar.calendarId,
            syncToken: 'expired_token',
          }),
        )
      },
    })

    const result = await runPrime(layer, getEventsE(mockAccount, mockCalendar, 'expired_token'))

    expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
      id: 'cal_1',
      syncToken: '',
    })
    expect(result.events).toEqual([])
    expect(result.nextSyncToken).toBeUndefined()
    expect(result.nextPageToken).toBeUndefined()
    expect(getEventsCalls).toBe(1)
  })
})
