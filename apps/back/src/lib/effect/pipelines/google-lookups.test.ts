import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Cause, Effect, Exit, Option } from 'effect'
import { map } from 'lodash'

vi.mock('../../../modules/convex', () => ({
  convexGoogleAccounts: {
    listByUserId: vi.fn(),
    getById: vi.fn(),
  },
  convexGoogleCalendars: {
    findByUserAndCalendarId: vi.fn(),
    findByAccountIdsAndWebhookResourceId: vi.fn(),
  },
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

import { convexGoogleAccounts, convexGoogleCalendars } from '../../../modules/convex'
import {
  getGoogleAccountFromCalendarE,
  getGoogleCalendarAndAccountForUserE,
  getGoogleCalendarAndAccountByWebhookResourceIdE,
} from './google-sync-events'

const googleCalendarFixture = {
  _id: 'cal_1',
  userId: 'user_1',
  googleAccountId: 'acc_1',
  calendarId: 'primary',
} as const

const googleAccountFixture = {
  _id: 'acc_1',
  userId: 'user_1',
  accountEmail: 'a@b.com',
  refresh_token: 'tok',
} as const

const expectConvexLookupFailure = async (
  eff: Effect.Effect<unknown, unknown, never>,
  expected: { operation: string; entityId?: string },
) => {
  const exit = await Effect.runPromiseExit(eff)
  expect(Exit.isFailure(exit)).toBe(true)
  if (!Exit.isFailure(exit)) return

  const err = Option.getOrUndefined(Cause.findErrorOption(exit.cause))

  expect(err).toMatchObject({ _tag: 'ConvexLookupError', ...expected })
}

describe('google-sync-events Connected Account lookups', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('getGoogleAccountFromCalendarE', () => {
    it('returns account when userId matches calendar owner', async () => {
      vi.mocked(convexGoogleAccounts.getById).mockResolvedValue(googleAccountFixture as any)

      const result = await Effect.runPromise(getGoogleAccountFromCalendarE('user_1', googleCalendarFixture as any))

      expect(result).toEqual(googleAccountFixture)
    })

    it('fails with ConvexLookupError on userId mismatch', async () => {
      await expectConvexLookupFailure(getGoogleAccountFromCalendarE('other', googleCalendarFixture as any), {
        operation: 'getGoogleAccountFromCalendar',
      })

      expect(convexGoogleAccounts.getById).not.toHaveBeenCalled()
    })
  })

  describe('getGoogleCalendarAndAccountForUserE', () => {
    it('returns googleCalendar and googleAccount when both exist', async () => {
      vi.mocked(convexGoogleCalendars.findByUserAndCalendarId).mockResolvedValue(googleCalendarFixture as any)
      vi.mocked(convexGoogleAccounts.getById).mockResolvedValue(googleAccountFixture as any)

      const result = await Effect.runPromise(getGoogleCalendarAndAccountForUserE('user_1', 'primary'))

      expect(result).toEqual({
        googleCalendar: googleCalendarFixture,
        googleAccount: googleAccountFixture,
      })
      expect(convexGoogleCalendars.findByUserAndCalendarId).toHaveBeenCalledWith({
        userId: 'user_1',
        calendarId: 'primary',
        fallbackUserId: undefined,
      })
      expect(convexGoogleAccounts.getById).toHaveBeenCalledWith('acc_1')
    })

    it('fails with ConvexLookupError when calendar is null', async () => {
      vi.mocked(convexGoogleCalendars.findByUserAndCalendarId).mockResolvedValue(null)

      await expectConvexLookupFailure(getGoogleCalendarAndAccountForUserE('user_1', 'missing'), {
        operation: 'findByUserAndCalendarId',
        entityId: 'missing',
      })
    })

    it('fails with ConvexLookupError when account is null', async () => {
      vi.mocked(convexGoogleCalendars.findByUserAndCalendarId).mockResolvedValue(googleCalendarFixture as any)
      vi.mocked(convexGoogleAccounts.getById).mockResolvedValue(null)

      await expectConvexLookupFailure(getGoogleCalendarAndAccountForUserE('user_1', 'primary'), {
        operation: 'getGoogleAccountById',
        entityId: 'acc_1',
      })
    })
  })

  describe('getGoogleCalendarAndAccountByWebhookResourceIdE', () => {
    it('resolves by webhook resource id', async () => {
      const accounts = map(
        [
          { _id: 'acc_a', userId: 'user_1' },
          { _id: 'acc_b', userId: 'user_1' },
        ],
        (a) => ({ ...googleAccountFixture, ...a }) as any,
      )
      const accountOnB = { ...googleAccountFixture, _id: 'acc_b' }
      const calOnB = {
        ...googleCalendarFixture,
        _id: 'cal_wh',
        googleAccountId: 'acc_b',
        webhookResourceId: 'wh_99',
      }

      vi.mocked(convexGoogleAccounts.listByUserId).mockResolvedValue(accounts)
      vi.mocked(convexGoogleCalendars.findByAccountIdsAndWebhookResourceId).mockResolvedValue(calOnB as any)
      vi.mocked(convexGoogleAccounts.getById).mockResolvedValue(accountOnB as any)

      const result = await Effect.runPromise(getGoogleCalendarAndAccountByWebhookResourceIdE('user_1', 'wh_99'))

      expect(result.googleCalendar).toEqual(calOnB)
      expect(result.googleAccount._id).toBe('acc_b')
      expect(convexGoogleCalendars.findByAccountIdsAndWebhookResourceId).toHaveBeenCalledWith({
        googleAccountIds: ['acc_a', 'acc_b'],
        webhookResourceId: 'wh_99',
      })
      expect(convexGoogleAccounts.getById).toHaveBeenCalledWith('acc_b')
    })
  })
})
