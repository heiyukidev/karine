import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Effect, Layer } from 'effect'
import { map, range } from 'lodash'
import { QStashService } from '../services/QStashService'
import { GoogleCalendarApi } from '../services/GoogleCalendarApi'
import { GoogleAuthService } from '../services/GoogleAuthService'
import { ConvexService } from '../services/ConvexService'

vi.mock('../../../modules/convex', () => ({
  convexGoogleCalendars: { update: vi.fn() },
}))

vi.mock('../../../modules/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock('@clerk/backend', () => ({
  createClerkClient: vi.fn(() => ({
    users: { getUser: vi.fn() },
  })),
}))

vi.mock('./google-api', () => ({
  getEventsE: vi.fn(),
  primeSyncTokenE: vi.fn(),
}))

import { convexGoogleCalendars } from '../../../modules/convex'
import logger from '../../../modules/logger'
import { getEventsE, primeSyncTokenE } from './google-api'
import { syncEventsWithGoogleEventE } from './google-sync-events'

const mockGetEventsE = vi.mocked(getEventsE)
const mockPrimeSyncTokenE = vi.mocked(primeSyncTokenE)

const mockUser = {
  _id: 'user_1',
  id: 'user_1',
  clerkId: 'clerk_1',
  email: 'a@b.com',
}
const mockAccount = {
  _id: 'acc_1',
  userId: 'user_1',
  refresh_token: 'tok',
  accountEmail: 'a@b.com',
  scope: 'calendar',
} as any
const mockCalendar = {
  _id: 'cal_1',
  userId: 'user_1',
  googleAccountId: 'acc_1',
  calendarId: 'primary',
  calendarName: 'Primary',
  syncToken: 'old_token',
  webhookResourceId: 'wh_1',
} as any

const publishedEvents: {
  eventId: string
  calendarId: string
  userId: string
  googleCalendarId?: string
}[] = []
const publishedNextTokens: {
  webhookResourceId: string
  userId: string
  nextSyncToken: string
  nextPageToken?: string
}[] = []

const TestQStashService = Layer.succeed(QStashService, {
  publishSyncEvent: (params) => {
    publishedEvents.push(params)
    return Effect.succeed(void 0)
  },
  publishSyncWithNextToken: (params) => {
    publishedNextTokens.push(params)
    return Effect.succeed(void 0)
  },
  verifySignature: () => Effect.succeed(void 0),
})

const StubLayers = Layer.mergeAll(
  TestQStashService,
  Layer.succeed(GoogleCalendarApi, {} as any),
  Layer.succeed(GoogleAuthService, {} as any),
  Layer.succeed(ConvexService, {
    query: () => Effect.succeed(null as never),
    mutation: () => Effect.succeed(null as never),
  } as any),
)

const run = <A, E>(
  effect: Effect.Effect<A, E, GoogleCalendarApi | GoogleAuthService | ConvexService | QStashService>,
) => Effect.runPromise(Effect.provide(effect, StubLayers))

describe('syncEventsWithGoogleEventE', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    publishedEvents.length = 0
    publishedNextTokens.length = 0
    vi.mocked(convexGoogleCalendars.update).mockResolvedValue(undefined as any)
    mockPrimeSyncTokenE.mockReturnValue(Effect.succeed(void 0))
  })

  it('empty sync token primes via primeSyncTokenE', async () => {
    await run(syncEventsWithGoogleEventE(mockUser, mockAccount, mockCalendar, '', undefined))

    expect(mockPrimeSyncTokenE).toHaveBeenCalledWith(mockAccount, mockCalendar)
    expect(mockGetEventsE).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledWith(
      'Empty sync token — priming without importing historical events',
      expect.objectContaining({
        calendarId: 'primary',
        userId: 'user_1',
      }),
    )
  })

  it('fetches events and publishes each via publishSyncEvent', async () => {
    const events = map(['e1', 'e2', 'e3'], (id) => ({ id })) as any[]
    mockGetEventsE.mockReturnValue(
      Effect.succeed({
        events,
        nextSyncToken: 'next_sync',
        nextPageToken: undefined,
      }),
    )

    await run(syncEventsWithGoogleEventE(mockUser, mockAccount, mockCalendar, 'sync_tok'))

    expect(mockGetEventsE).toHaveBeenCalledWith(mockAccount, mockCalendar, 'sync_tok', undefined)
    expect(publishedEvents).toEqual(
      map(events, (e) => ({
        eventId: e.id,
        calendarId: 'primary',
        userId: 'user_1',
        googleCalendarId: 'cal_1',
      })),
    )
    expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
      id: 'cal_1',
      syncToken: 'next_sync',
    })
  })

  it('when nextPageToken only, publishes publishSyncWithNextToken', async () => {
    mockGetEventsE.mockReturnValue(
      Effect.succeed({
        events: [],
        nextSyncToken: undefined,
        nextPageToken: 'page_2',
      }),
    )

    await run(syncEventsWithGoogleEventE(mockUser, mockAccount, mockCalendar, 'current_sync'))

    expect(publishedNextTokens).toEqual([
      {
        webhookResourceId: 'wh_1',
        userId: 'user_1',
        nextSyncToken: 'current_sync',
        nextPageToken: 'page_2',
      },
    ])
    expect(convexGoogleCalendars.update).not.toHaveBeenCalled()
  })

  it('updates sync token when nextSyncToken and no nextPageToken', async () => {
    mockGetEventsE.mockReturnValue(
      Effect.succeed({
        events: [{ id: 'x' } as any],
        nextSyncToken: 'fresh_token',
        nextPageToken: undefined,
      }),
    )

    await run(syncEventsWithGoogleEventE(mockUser, mockAccount, mockCalendar, 'old'))

    expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
      id: 'cal_1',
      syncToken: 'fresh_token',
    })
  })

  it('empty events with no tokens logs only', async () => {
    mockGetEventsE.mockReturnValue(
      Effect.succeed({
        events: [],
        nextSyncToken: undefined,
        nextPageToken: undefined,
      }),
    )

    await run(syncEventsWithGoogleEventE(mockUser, mockAccount, mockCalendar, 'tok'))

    expect(logger.debug).toHaveBeenCalledWith('No events to sync', expect.objectContaining({ calendarId: 'primary' }))
    expect(convexGoogleCalendars.update).not.toHaveBeenCalled()
    expect(publishedEvents).toHaveLength(0)
  })

  it('chunks 15 events into batches of 10 for publishing', async () => {
    const events = map(range(15), (i) => ({ id: `ev_${i}` })) as any[]
    mockGetEventsE.mockReturnValue(
      Effect.succeed({
        events,
        nextSyncToken: 's',
        nextPageToken: undefined,
      }),
    )

    await run(syncEventsWithGoogleEventE(mockUser, mockAccount, mockCalendar, 'tok'))

    expect(publishedEvents).toHaveLength(15)
    expect(map(publishedEvents, 'eventId').sort()).toEqual(map(range(15), (i) => `ev_${i}`).sort())
  })
})
