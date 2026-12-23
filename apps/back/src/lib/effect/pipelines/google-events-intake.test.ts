import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Cause, Effect, Exit, Layer, Option } from 'effect'
import { get } from 'lodash'
import { ConvexLookupError, GoogleApiError, QStashPublishError, WebhookError } from '../errors'
import { QStashService } from '../services/QStashService'

vi.mock('../../../constants', () => ({
  __google_client_secret__: 'test-client-secret',
  __app_url__: 'https://app.example.com',
  __google_client_id__: 'test-client-id',
  __google_redirect_url__: 'https://api.example.com',
  __clerk_secret_key__: 'test-key',
}))

vi.mock('@clerk/backend', () => ({
  createClerkClient: vi.fn(() => ({
    users: { getUser: vi.fn() },
  })),
}))

vi.mock('../../../modules/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock('../../../modules/posthog', () => ({
  captureDomainEvent: vi.fn(),
}))

vi.mock('../../../modules/convex', () => ({
  convexUsers: { getById: vi.fn() },
  convexGoogleCalendars: {
    findByWebhookIds: vi.fn(),
    getById: vi.fn(),
    findByUserAndCalendarId: vi.fn(),
  },
}))

vi.mock('./google-api', () => {
  const { Effect } = require('effect')
  return {
    getEventByIdE: vi.fn(() => Effect.succeed(null)),
  }
})

vi.mock('./google-sync-db', () => {
  const { Effect } = require('effect')
  return {
    syncWithDBE: vi.fn(() => Effect.void),
  }
})

vi.mock('./google-sync-events', async (importOriginal) => {
  const { Effect } = await import('effect')
  const actual = await importOriginal<typeof import('./google-sync-events')>()
  return {
    ...actual,
    getGoogleAccountFromCalendarE: vi.fn(() =>
      Effect.succeed({
        _id: 'acc_1',
        userId: 'user_1',
        accountEmail: 'a@b.com',
        refresh_token: 'tok',
      }),
    ),
    getGoogleCalendarAndAccountByWebhookResourceIdE: vi.fn(() => Effect.succeed(null)),
    syncEventsWithGoogleEventE: vi.fn(() => Effect.void),
  }
})

import { convexUsers, convexGoogleCalendars } from '../../../modules/convex'
import { captureDomainEvent } from '../../../modules/posthog'
import { getEventByIdE } from './google-api'
import { syncWithDBE } from './google-sync-db'
import {
  getGoogleAccountFromCalendarE,
  getGoogleCalendarAndAccountByWebhookResourceIdE,
  syncEventsWithGoogleEventE,
} from './google-sync-events'
import { qstashEventsBulkE, qstashEventSyncE, webhookCalendarSyncE } from './google-events-intake'

const publishSyncWithNextToken = vi.fn(
  (_params?: unknown): Effect.Effect<void, QStashPublishError> => Effect.succeed(void 0),
)

const verifySignature = vi.fn((_params?: unknown): Effect.Effect<void, WebhookError> => Effect.succeed(void 0))

const TestQStashService = Layer.succeed(QStashService, {
  publishSyncEvent: () => Effect.succeed(void 0),
  publishSyncWithNextToken: (params) => publishSyncWithNextToken(params),
  verifySignature: (params) => verifySignature(params),
})

const qstashHop = { signature: 'valid-sig', body: '{}' }

const run = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.runPromise(Effect.provide(effect, TestQStashService) as Effect.Effect<A, E>)

const runExit = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.runPromiseExit(Effect.provide(effect, TestQStashService) as Effect.Effect<A, E>)

const expectFailTag = async <A, E, R>(effect: Effect.Effect<A, E, R>, tag: string) => {
  const exit = await runExit(effect)
  expect(Exit.isFailure(exit)).toBe(true)
  if (!Exit.isFailure(exit)) return undefined
  const err = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
  expect(get(err, '_tag')).toBe(tag)
  return err
}

const convexUser = {
  _id: 'user_1',
  clerkId: 'clerk_1',
  email: 'user@test.com',
}

describe('google-events-intake', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    publishSyncWithNextToken.mockImplementation(() => Effect.succeed(void 0))
    verifySignature.mockImplementation(() => Effect.succeed(void 0))
    vi.mocked(getEventByIdE).mockReturnValue(Effect.succeed(null) as any)
    vi.mocked(syncWithDBE).mockReturnValue(Effect.void as any)
    vi.mocked(getGoogleAccountFromCalendarE).mockReturnValue(
      Effect.succeed({
        _id: 'acc_1',
        userId: 'user_1',
        accountEmail: 'a@b.com',
        refresh_token: 'tok',
      }) as any,
    )
    vi.mocked(getGoogleCalendarAndAccountByWebhookResourceIdE).mockReturnValue(Effect.succeed(null) as any)
    vi.mocked(syncEventsWithGoogleEventE).mockReturnValue(Effect.void as any)
  })

  describe('webhookCalendarSyncE', () => {
    it('ignores webhooks missing resource headers', async () => {
      await run(webhookCalendarSyncE('primary', 'exists', undefined, undefined))
      expect(convexGoogleCalendars.findByWebhookIds).not.toHaveBeenCalled()
    })

    it('ignores an unknown calendar subscription', async () => {
      vi.mocked(convexGoogleCalendars.findByWebhookIds).mockResolvedValueOnce(null)
      await run(webhookCalendarSyncE('primary', 'exists', 'wh_1', 'ch_1'))
      expect(convexUsers.getById).not.toHaveBeenCalled()
    })

    it('fails with ConvexLookupError when the calendar subscription lookup throws', async () => {
      vi.mocked(convexGoogleCalendars.findByWebhookIds).mockRejectedValueOnce(new Error('convex down'))
      await expectFailTag(webhookCalendarSyncE('primary', 'exists', 'wh_1', 'ch_1'), 'ConvexLookupError')
      expect(convexUsers.getById).not.toHaveBeenCalled()
    })

    it('ignores a disabled calendar', async () => {
      vi.mocked(convexGoogleCalendars.findByWebhookIds).mockResolvedValueOnce({
        _id: 'cal_1',
        calendarId: 'primary',
        userId: 'user_1',
        isSyncActive: false,
      } as any)
      await run(webhookCalendarSyncE('primary', 'exists', 'wh_1', 'ch_1'))
      expect(convexUsers.getById).not.toHaveBeenCalled()
    })

    it('fails with ConvexLookupError when the Convex user is missing', async () => {
      vi.mocked(convexGoogleCalendars.findByWebhookIds).mockResolvedValueOnce({
        _id: 'cal_1',
        calendarId: 'primary',
        userId: 'user_1',
        isSyncActive: true,
        webhookResourceId: 'wh_1',
        syncToken: 'tok',
      } as any)
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(null)

      await expectFailTag(webhookCalendarSyncE('primary', 'exists', 'wh_1', 'ch_1'), 'ConvexLookupError')
      expect(publishSyncWithNextToken).not.toHaveBeenCalled()
    })

    it('publishes QStash drain when resourceState is exists', async () => {
      vi.mocked(convexGoogleCalendars.findByWebhookIds).mockResolvedValueOnce({
        _id: 'cal_1',
        calendarId: 'primary',
        userId: 'user_1',
        isSyncActive: true,
        webhookResourceId: 'wh_1',
        syncToken: 'tok',
      } as any)
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)

      await run(webhookCalendarSyncE('primary', 'exists', 'wh_1', 'ch_1'))
      expect(captureDomainEvent).toHaveBeenCalledWith('user_1', 'google_calendar_webhook_received', {
        resource_state: 'exists',
        sync_active: 1,
      })
      expect(publishSyncWithNextToken).toHaveBeenCalledWith({
        webhookResourceId: 'wh_1',
        userId: 'user_1',
        nextSyncToken: 'tok',
      })
    })

    it('fails when publishSyncWithNextToken fails', async () => {
      vi.mocked(convexGoogleCalendars.findByWebhookIds).mockResolvedValueOnce({
        _id: 'cal_1',
        calendarId: 'primary',
        userId: 'user_1',
        isSyncActive: true,
        webhookResourceId: 'wh_1',
        syncToken: 'tok',
      } as any)
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      publishSyncWithNextToken.mockImplementation(() =>
        Effect.fail(new QStashPublishError({ queue: 'google-events-sync', message: 'qstash down' })),
      )

      await expectFailTag(webhookCalendarSyncE('primary', 'exists', 'wh_1', 'ch_1'), 'QStashPublishError')
    })

    it('ignores webhooks whose resourceState is not exists', async () => {
      vi.mocked(convexGoogleCalendars.findByWebhookIds).mockResolvedValueOnce({
        _id: 'cal_1',
        calendarId: 'primary',
        userId: 'user_1',
        isSyncActive: true,
        webhookResourceId: 'wh_1',
        syncToken: 'tok',
      } as any)
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)

      await run(webhookCalendarSyncE('primary', 'sync', 'wh_1', 'ch_1'))
      expect(publishSyncWithNextToken).not.toHaveBeenCalled()
    })
  })

  describe('qstashEventSyncE', () => {
    it('fails with WebhookError when the signature is missing before persist', async () => {
      await expectFailTag(
        qstashEventSyncE(
          { eventId: 'ev_1', userId: 'user_1', googleCalendarId: 'cal_1' },
          { signature: undefined, body: '{}' },
        ),
        'WebhookError',
      )
      expect(syncWithDBE).not.toHaveBeenCalled()
    })

    it('fails with WebhookError when the signature is rejected before persist', async () => {
      verifySignature.mockImplementation(() => Effect.fail(new WebhookError({ reason: 'invalid_signature' })))
      await expectFailTag(
        qstashEventSyncE(
          { eventId: 'ev_1', userId: 'user_1', googleCalendarId: 'cal_1' },
          { signature: 'bad-sig', body: '{}' },
        ),
        'WebhookError',
      )
      expect(syncWithDBE).not.toHaveBeenCalled()
    })

    it('fails with ValidationError when calendar ids are missing', async () => {
      await expectFailTag(qstashEventSyncE({ eventId: 'ev_1', userId: 'user_1' }, qstashHop), 'ValidationError')
      expect(convexUsers.getById).not.toHaveBeenCalled()
    })

    it('fails with ConvexLookupError when the Convex user is missing', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(null)
      await expectFailTag(
        qstashEventSyncE({ eventId: 'ev_1', userId: 'user_1', googleCalendarId: 'cal_1' }, qstashHop),
        'ConvexLookupError',
      )
      expect(convexGoogleCalendars.getById).not.toHaveBeenCalled()
    })

    it('fails with ConvexLookupError on calendar ownership mismatch', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce({
        _id: 'cal_1',
        userId: 'other_user',
        calendarId: 'primary',
        isSyncActive: true,
      } as any)
      await expectFailTag(
        qstashEventSyncE({ eventId: 'ev_1', userId: 'user_1', googleCalendarId: 'cal_1' }, qstashHop),
        'ConvexLookupError',
      )
      expect(getEventByIdE).not.toHaveBeenCalled()
    })

    it('fails with ConvexLookupError when the calendar is not found', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce(null)
      await expectFailTag(
        qstashEventSyncE({ eventId: 'ev_1', userId: 'user_1', googleCalendarId: 'cal_1' }, qstashHop),
        'ConvexLookupError',
      )
      expect(getEventByIdE).not.toHaveBeenCalled()
    })

    it('fails with ConvexLookupError when the calendar lookup throws', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(convexGoogleCalendars.getById).mockRejectedValueOnce(new Error('convex down'))
      await expectFailTag(
        qstashEventSyncE({ eventId: 'ev_1', userId: 'user_1', googleCalendarId: 'cal_1' }, qstashHop),
        'ConvexLookupError',
      )
      expect(getEventByIdE).not.toHaveBeenCalled()
    })

    it('skips a disabled calendar', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce({
        _id: 'cal_1',
        userId: 'user_1',
        calendarId: 'primary',
        isSyncActive: false,
      } as any)
      await run(qstashEventSyncE({ eventId: 'ev_1', userId: 'user_1', googleCalendarId: 'cal_1' }, qstashHop))
      expect(getEventByIdE).not.toHaveBeenCalled()
    })

    it('skips syncWithDBE when getEventByIdE succeeds with null', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce({
        _id: 'cal_1',
        userId: 'user_1',
        calendarId: 'primary',
        isSyncActive: true,
      } as any)
      vi.mocked(getEventByIdE).mockReturnValueOnce(Effect.succeed(null) as any)

      await run(qstashEventSyncE({ eventId: 'ev_1', userId: 'user_1', googleCalendarId: 'cal_1' }, qstashHop))
      expect(syncWithDBE).not.toHaveBeenCalled()
    })

    it('fails when getEventByIdE fails with a tagged error', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce({
        _id: 'cal_1',
        userId: 'user_1',
        calendarId: 'primary',
        isSyncActive: true,
      } as any)
      vi.mocked(getEventByIdE).mockReturnValueOnce(
        Effect.fail(new GoogleApiError({ status: 500, message: 'google down' })) as any,
      )

      await expectFailTag(
        qstashEventSyncE({ eventId: 'ev_1', userId: 'user_1', googleCalendarId: 'cal_1' }, qstashHop),
        'GoogleApiError',
      )
      expect(syncWithDBE).not.toHaveBeenCalled()
    })

    it('syncs the Google Event when found', async () => {
      const calendar = {
        _id: 'cal_1',
        userId: 'user_1',
        calendarId: 'primary',
        isSyncActive: true,
      }
      const event = { id: 'ev_1' }
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce(calendar as any)
      vi.mocked(getEventByIdE).mockReturnValueOnce(Effect.succeed(event) as any)

      await run(qstashEventSyncE({ eventId: 'ev_1', userId: 'user_1', googleCalendarId: 'cal_1' }, qstashHop))
      expect(syncWithDBE).toHaveBeenCalledWith(event, calendar, expect.objectContaining({ id: 'user_1' }))
    })

    it('fails when syncWithDBE fails', async () => {
      const calendar = {
        _id: 'cal_1',
        userId: 'user_1',
        calendarId: 'primary',
        isSyncActive: true,
      }
      const event = { id: 'ev_1' }
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce(calendar as any)
      vi.mocked(getEventByIdE).mockReturnValueOnce(Effect.succeed(event) as any)
      vi.mocked(syncWithDBE).mockReturnValueOnce(
        Effect.fail(new ConvexLookupError({ operation: 'syncWithDB', entityId: 'ev_1' })) as any,
      )

      await expectFailTag(
        qstashEventSyncE({ eventId: 'ev_1', userId: 'user_1', googleCalendarId: 'cal_1' }, qstashHop),
        'ConvexLookupError',
      )
    })
  })

  describe('qstashEventsBulkE', () => {
    it('fails with WebhookError when the signature is missing before Event sync', async () => {
      await expectFailTag(
        qstashEventsBulkE(
          {
            webhookResourceId: 'wh_1',
            userId: 'user_1',
            nextSyncToken: 'tok',
          },
          { signature: undefined, body: '{}' },
        ),
        'WebhookError',
      )
      expect(syncEventsWithGoogleEventE).not.toHaveBeenCalled()
    })

    it('fails with ConvexLookupError when the Convex user is missing', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(null)
      await expectFailTag(
        qstashEventsBulkE(
          {
            webhookResourceId: 'wh_1',
            userId: 'user_1',
            nextSyncToken: 'tok',
          },
          qstashHop,
        ),
        'ConvexLookupError',
      )
      expect(getGoogleCalendarAndAccountByWebhookResourceIdE).not.toHaveBeenCalled()
    })

    it('fails with ConvexLookupError when the Convex user lookup throws', async () => {
      vi.mocked(convexUsers.getById).mockRejectedValueOnce(new Error('convex down'))
      await expectFailTag(
        qstashEventsBulkE(
          {
            webhookResourceId: 'wh_1',
            userId: 'user_1',
            nextSyncToken: 'tok',
          },
          qstashHop,
        ),
        'ConvexLookupError',
      )
      expect(getGoogleCalendarAndAccountByWebhookResourceIdE).not.toHaveBeenCalled()
    })

    it('fails when getGoogleCalendarAndAccountByWebhookResourceIdE fails', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(getGoogleCalendarAndAccountByWebhookResourceIdE).mockReturnValueOnce(
        Effect.fail(
          new ConvexLookupError({
            operation: 'findByAccountIdsAndWebhookResourceId',
            entityId: 'wh_1',
            message: 'Google calendar not found for webhook: wh_1',
          }),
        ) as any,
      )
      await expectFailTag(
        qstashEventsBulkE(
          {
            webhookResourceId: 'wh_1',
            userId: 'user_1',
            nextSyncToken: 'tok',
          },
          qstashHop,
        ),
        'ConvexLookupError',
      )
      expect(syncEventsWithGoogleEventE).not.toHaveBeenCalled()
    })

    it('skips a disabled calendar', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(getGoogleCalendarAndAccountByWebhookResourceIdE).mockReturnValueOnce(
        Effect.succeed({
          googleCalendar: { _id: 'cal_1', calendarId: 'primary', isSyncActive: false },
          googleAccount: { _id: 'acc_1', userId: 'user_1', accountEmail: 'a@b.com' },
        }) as any,
      )
      await run(
        qstashEventsBulkE(
          {
            webhookResourceId: 'wh_1',
            userId: 'user_1',
            nextSyncToken: 'tok',
          },
          qstashHop,
        ),
      )
      expect(syncEventsWithGoogleEventE).not.toHaveBeenCalled()
    })

    it('drains events for an active calendar', async () => {
      const googleCalendar = { _id: 'cal_1', calendarId: 'primary', isSyncActive: true }
      const googleAccount = { _id: 'acc_1', userId: 'user_1', accountEmail: 'a@b.com' }
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(getGoogleCalendarAndAccountByWebhookResourceIdE).mockReturnValueOnce(
        Effect.succeed({ googleCalendar, googleAccount }) as any,
      )
      await run(
        qstashEventsBulkE(
          {
            webhookResourceId: 'wh_1',
            userId: 'user_1',
            nextSyncToken: 'tok',
            nextPageToken: 'page_2',
          },
          qstashHop,
        ),
      )
      expect(syncEventsWithGoogleEventE).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'user_1' }),
        googleAccount,
        googleCalendar,
        'tok',
        'page_2',
      )
    })

    it('fails when syncEventsWithGoogleEventE fails', async () => {
      const googleCalendar = { _id: 'cal_1', calendarId: 'primary', isSyncActive: true }
      const googleAccount = { _id: 'acc_1', userId: 'user_1', accountEmail: 'a@b.com' }
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(getGoogleCalendarAndAccountByWebhookResourceIdE).mockReturnValueOnce(
        Effect.succeed({ googleCalendar, googleAccount }) as any,
      )
      vi.mocked(syncEventsWithGoogleEventE).mockReturnValueOnce(
        Effect.fail(new GoogleApiError({ status: 500, message: 'google down' })) as any,
      )
      await expectFailTag(
        qstashEventsBulkE(
          {
            webhookResourceId: 'wh_1',
            userId: 'user_1',
            nextSyncToken: 'tok',
          },
          qstashHop,
        ),
        'GoogleApiError',
      )
    })
  })
})
