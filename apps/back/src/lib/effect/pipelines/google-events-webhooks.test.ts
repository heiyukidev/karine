import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Effect, Layer } from 'effect'
import { get, map, some } from 'lodash'
import { GoogleCalendarApi } from '../services/GoogleCalendarApi'
import { GoogleAuthService } from '../services/GoogleAuthService'
import { QStashService } from '../services/QStashService'
import { GoogleApiError } from '../errors'

vi.mock('../../../modules/convex', () => ({
  convexGoogleAccounts: { listByUserId: vi.fn() },
  convexGoogleCalendars: {
    update: vi.fn(),
    listByGoogleAccountId: vi.fn(),
    findByAccountIdsAndCalendarId: vi.fn(),
    upsert: vi.fn(),
  },
  convexTeams: { listByMember: vi.fn() },
}))

vi.mock('../../../modules/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock('../../../constants', () => ({
  __google_redirect_url__: 'https://test.example.com',
  __clerk_secret_key__: 'test-key',
  EXCLUDED_GOOGLE_CALENDARS: ['e_2_en#weeknum@group.v.calendar.google.com'],
}))

vi.mock('@clerk/backend', () => ({
  createClerkClient: vi.fn(() => ({
    users: { getUser: vi.fn() },
  })),
}))

vi.mock('./google-sync-events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./google-sync-events')>()
  return {
    ...actual,
    syncEventsWithGoogleEventE: vi.fn(),
  }
})

import { convexGoogleAccounts, convexGoogleCalendars, convexTeams } from '../../../modules/convex'
import logger from '../../../modules/logger'
import { syncEventsWithGoogleEventE } from './google-sync-events'
import { watchGoogleCalendarE } from './google-events-webhooks'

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
  syncToken: '',
  webhookResourceId: 'wh_1',
  webhookChannelId: 'ch_1',
  webhookExpiration: String(Date.now() + 86400000),
  isSyncActive: true,
  isWebhookSupported: true,
} as any

const mockUser = {
  _id: 'user_1',
  id: 'user_1',
  clerkId: 'clerk_1',
  email: 'a@b.com',
}

const mockInboxTeam = {
  _id: 'inbox_1',
  isDeletable: false,
  name: 'Inbox',
}

const TestGoogleAuthService = Layer.succeed(GoogleAuthService, {
  getAccessToken: () => Effect.succeed('test-token'),
  exchangeCode: () => Effect.succeed({ refreshToken: 'rt', scope: 's' }),
  getUserInfo: () => Effect.succeed({ email: 'test@test.com' }),
})

const makeTestCalendarApi = (overrides: Record<string, any> = {}) =>
  Layer.succeed(GoogleCalendarApi, {
    getEvents: () =>
      Effect.succeed({
        events: [],
        nextSyncToken: undefined,
        nextPageToken: undefined,
      }),
    getEventById: () => Effect.succeed(null),
    watchCalendar: () =>
      Effect.succeed({
        resourceId: 'res_1',
        expiration: String(Date.now() + 86400000),
      }),
    stopChannel: () => Effect.succeed(void 0),
    listCalendars: () => Effect.succeed([]),
    getInstances: () => Effect.succeed([]),
    ...overrides,
  } as any)

const TestQStashService = Layer.succeed(QStashService, {
  publishSyncEvent: () => Effect.succeed(void 0),
  publishSyncWithNextToken: () => Effect.succeed(void 0),
  verifySignature: () => Effect.succeed(void 0),
})

const TestLayer = Layer.mergeAll(TestGoogleAuthService, makeTestCalendarApi(), TestQStashService)

const run = <A, E>(
  effect: Effect.Effect<A, E, GoogleCalendarApi | GoogleAuthService | QStashService>,
  layer: Layer.Layer<GoogleCalendarApi | GoogleAuthService | QStashService> = TestLayer,
) => Effect.runPromise(Effect.provide(effect, layer))

const stubWatchConvex = (calendars: (typeof mockCalendar)[] = [mockCalendar]) => {
  vi.mocked(convexGoogleAccounts.listByUserId).mockResolvedValue([mockAccount])
  vi.mocked(convexGoogleCalendars.listByGoogleAccountId).mockResolvedValue(calendars)
  vi.mocked(convexGoogleCalendars.findByAccountIdsAndCalendarId).mockResolvedValue(null)
  vi.mocked(convexGoogleCalendars.upsert).mockResolvedValue('cal_new' as any)
  vi.mocked(convexTeams.listByMember).mockResolvedValue([mockInboxTeam] as any)
}

describe('google-events-webhooks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(convexGoogleCalendars.update).mockResolvedValue(undefined as any)
    vi.mocked(syncEventsWithGoogleEventE).mockReturnValue(Effect.void)
    stubWatchConvex()
  })

  describe('watchGoogleCalendarE', () => {
    it('skips calendar when isSyncActive is false', async () => {
      const stopChannel = vi.fn(() => Effect.succeed(void 0))
      const watchCalendar = vi.fn(() =>
        Effect.succeed({
          resourceId: 'res_1',
          expiration: String(Date.now() + 86400000),
        }),
      )
      stubWatchConvex([{ ...mockCalendar, isSyncActive: false }])

      await run(
        watchGoogleCalendarE(mockUser),
        Layer.mergeAll(TestGoogleAuthService, makeTestCalendarApi({ stopChannel, watchCalendar }), TestQStashService),
      )

      expect(logger.debug).toHaveBeenCalledWith(
        'Skipping calendar with isSyncActive=false',
        expect.objectContaining({
          calendarId: 'primary',
          calendarName: 'Primary',
        }),
      )
      expect(stopChannel).not.toHaveBeenCalled()
      expect(watchCalendar).not.toHaveBeenCalled()
      expect(syncEventsWithGoogleEventE).not.toHaveBeenCalled()
    })

    it('stops and renews when a webhook channel exists', async () => {
      const stopChannel = vi.fn(() => Effect.succeed(void 0))
      const watchCalendar = vi.fn(() =>
        Effect.succeed({
          resourceId: 'res_new',
          expiration: '9999999999999',
        }),
      )

      await run(
        watchGoogleCalendarE(mockUser),
        Layer.mergeAll(TestGoogleAuthService, makeTestCalendarApi({ stopChannel, watchCalendar }), TestQStashService),
      )

      expect(stopChannel).toHaveBeenCalledWith({
        accessToken: 'test-token',
        channelId: 'ch_1',
        resourceId: 'wh_1',
      })
      expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
        id: 'cal_1',
        webhookChannelId: '',
        webhookResourceId: '',
        webhookExpiration: '',
      })
      expect(watchCalendar).toHaveBeenCalled()
      const updateCalls = vi.mocked(convexGoogleCalendars.update).mock.calls
      expect(some(updateCalls, (c) => get(c, [0, 'webhookResourceId']) === 'res_new')).toBe(true)
      expect(
        some(
          updateCalls,
          (c) =>
            Boolean(get(c, [0, 'webhookChannelId'])) &&
            get(c, [0, 'webhookExpiration']) === '9999999999999' &&
            get(c, [0, 'isWebhookSupported']) === true,
        ),
      ).toBe(true)
    })

    it('marks webhook unsupported on push-not-supported', async () => {
      const watchCalendar = vi.fn(() =>
        Effect.fail(
          new GoogleApiError({
            status: 400,
            message: 'Push notifications are not supported for requested resource',
          }),
        ),
      )
      stubWatchConvex([
        {
          ...mockCalendar,
          webhookChannelId: '',
          webhookResourceId: '',
        },
      ])

      await run(
        watchGoogleCalendarE(mockUser),
        Layer.mergeAll(TestGoogleAuthService, makeTestCalendarApi({ watchCalendar }), TestQStashService),
      )

      expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
        id: 'cal_1',
        isWebhookSupported: false,
      })
    })

    it('does not call sync when skipSync is true', async () => {
      await run(watchGoogleCalendarE(mockUser, true))

      expect(syncEventsWithGoogleEventE).not.toHaveBeenCalled()
    })

    it('upserts new calendars discovered from listCalendars', async () => {
      const listed = [
        { id: 'cal_new@group.calendar.google.com', summary: 'Work', accessRole: 'owner' },
        { id: 'cal_busy@group.calendar.google.com', summary: 'Busy', accessRole: 'freeBusyReader' },
        { id: 'cal_known@group.calendar.google.com', summary: 'Known', accessRole: 'owner' },
        {
          id: 'e_2_en#weeknum@group.v.calendar.google.com',
          summary: 'Week numbers',
          accessRole: 'reader',
        },
      ]
      const listCalendars = vi.fn(() => Effect.succeed(listed as any))
      stubWatchConvex([])
      vi.mocked(convexGoogleCalendars.findByAccountIdsAndCalendarId).mockImplementation(async ({ calendarId }) => {
        if (calendarId === 'cal_known@group.calendar.google.com') {
          return { _id: 'cal_known', calendarId } as any
        }
        return null
      })

      await run(
        watchGoogleCalendarE(mockUser),
        Layer.mergeAll(TestGoogleAuthService, makeTestCalendarApi({ listCalendars }), TestQStashService),
      )

      expect(listCalendars).toHaveBeenCalledWith({ accessToken: 'test-token' })
      expect(convexGoogleCalendars.upsert).toHaveBeenCalledTimes(2)
      expect(convexGoogleCalendars.upsert).toHaveBeenCalledWith({
        userId: 'user_1',
        googleAccountId: 'acc_1',
        calendarName: 'Work',
        targetTeamId: 'inbox_1',
        syncToken: '',
        calendarId: 'cal_new@group.calendar.google.com',
        webhookResourceId: '',
        webhookChannelId: '',
        webhookExpiration: '',
        isSyncActive: true,
      })
      expect(convexGoogleCalendars.upsert).toHaveBeenCalledWith({
        userId: 'user_1',
        googleAccountId: 'acc_1',
        calendarName: 'Week numbers',
        targetTeamId: 'inbox_1',
        syncToken: '',
        calendarId: 'e_2_en#weeknum@group.v.calendar.google.com',
        webhookResourceId: '',
        webhookChannelId: '',
        webhookExpiration: '',
        isSyncActive: false,
      })
      const upsertedIds = map(vi.mocked(convexGoogleCalendars.upsert).mock.calls, (c) => get(c, [0, 'calendarId']))
      expect(upsertedIds).not.toContain('cal_busy@group.calendar.google.com')
      expect(upsertedIds).not.toContain('cal_known@group.calendar.google.com')
    })

    it('401 on watch marks calendar inactive', async () => {
      const watchCalendar = vi.fn(() => Effect.fail(new GoogleApiError({ status: 401, message: 'Unauthorized' })))
      stubWatchConvex([
        {
          ...mockCalendar,
          webhookChannelId: '',
          webhookResourceId: '',
          isSyncActive: true,
        },
      ])

      await run(
        watchGoogleCalendarE(mockUser),
        Layer.mergeAll(TestGoogleAuthService, makeTestCalendarApi({ watchCalendar }), TestQStashService),
      )

      expect(logger.warn).toHaveBeenCalledWith(
        'Calendar access denied, marking as inactive',
        expect.objectContaining({ calendarId: 'primary' }),
      )
      expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
        id: 'cal_1',
        isSyncActive: false,
      })
    })
  })
})
