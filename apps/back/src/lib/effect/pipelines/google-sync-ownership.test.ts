import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Cause, Effect, Exit, Layer, Option } from 'effect'

vi.mock('../../../modules/convex', () => ({
  convexGoogleAccounts: {
    listByUserId: vi.fn(),
    getById: vi.fn(),
    findByUserAndEmail: vi.fn(),
    findByAccountEmail: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
  },
  convexGoogleCalendars: {
    findByUserAndCalendarId: vi.fn(),
    findByAccountIdsAndCalendarId: vi.fn(),
    findByAccountIdsAndWebhookResourceId: vi.fn(),
    listByGoogleAccountId: vi.fn(),
    update: vi.fn(),
  },
}))

vi.mock('../../../modules/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import { convexGoogleAccounts, convexGoogleCalendars } from '../../../modules/convex'
import { GoogleAuthService } from '../services/GoogleAuthService'
import {
  getGoogleCalendarAndAccountForUserE,
  getGoogleCalendarAndAccountByWebhookResourceIdE,
} from './google-sync-events'
import { createOrUpdateGoogleEventAccountE } from './google-events-ingress'

const TestGoogleAuthService = Layer.succeed(GoogleAuthService, {
  getAccessToken: () => Effect.succeed('test-token'),
  exchangeCode: (code: string) => Effect.succeed({ refreshToken: `rt_${code}`, scope: 'calendar' }),
  getUserInfo: () => Effect.succeed({ email: 'a@b.com' }),
})

const run = <A, E>(effect: Effect.Effect<A, E, GoogleAuthService>) =>
  Effect.runPromise(Effect.provide(effect, TestGoogleAuthService))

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

describe('google sync ownership', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('getGoogleCalendarAndAccountForUserE', () => {
    it('fails with ConvexLookupError when userId does not match calendar owner', async () => {
      vi.mocked(convexGoogleCalendars.findByUserAndCalendarId).mockResolvedValue({
        _id: 'cal_1',
        userId: 'other',
        googleAccountId: 'acc_1',
        calendarId: 'primary',
      } as any)

      await expectConvexLookupFailure(getGoogleCalendarAndAccountForUserE('user_1', 'primary'), {
        operation: 'getGoogleAccountFromCalendar',
      })

      expect(convexGoogleAccounts.getById).not.toHaveBeenCalled()
    })
  })

  describe('getGoogleCalendarAndAccountByWebhookResourceIdE', () => {
    it('fails with ConvexLookupError when user has no accounts', async () => {
      vi.mocked(convexGoogleAccounts.listByUserId).mockResolvedValue([])

      await expectConvexLookupFailure(getGoogleCalendarAndAccountByWebhookResourceIdE('user_1', 'wh_res_1'), {
        operation: 'listByUserId',
        entityId: 'user_1',
      })
    })

    it('fails with ConvexLookupError when webhook resource id not matched', async () => {
      vi.mocked(convexGoogleAccounts.listByUserId).mockResolvedValue([{ _id: 'acc_1' }] as any)
      vi.mocked(convexGoogleCalendars.findByAccountIdsAndWebhookResourceId).mockResolvedValue(null)

      await expectConvexLookupFailure(getGoogleCalendarAndAccountByWebhookResourceIdE('user_1', 'wh_missing'), {
        operation: 'findByAccountIdsAndWebhookResourceId',
        entityId: 'wh_missing',
      })
    })
  })

  describe('createOrUpdateGoogleEventAccountE – calendar userId rewrite', () => {
    it('rewrites linked calendar userIds when account ownership changes', async () => {
      vi.mocked(convexGoogleAccounts.findByUserAndEmail).mockResolvedValue({
        _id: 'acc_1',
        userId: 'old_user',
        accountEmail: 'a@b.com',
        refresh_token: 'old_tok',
        scope: 'calendar',
        isLegacyOnly: true,
      } as any)
      vi.mocked(convexGoogleAccounts.update).mockResolvedValue({
        _id: 'acc_1',
        userId: 'new_user',
      } as any)
      vi.mocked(convexGoogleCalendars.listByGoogleAccountId).mockResolvedValue([
        { _id: 'cal_1', userId: 'old_user', googleAccountId: 'acc_1' },
        { _id: 'cal_2', userId: 'old_user', googleAccountId: 'acc_1' },
      ] as any)
      vi.mocked(convexGoogleCalendars.update).mockResolvedValue({
        _id: 'cal_1',
      } as any)

      await run(createOrUpdateGoogleEventAccountE('new_user', 'tok', 'calendar'))

      expect(convexGoogleAccounts.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'acc_1', userId: 'new_user' }),
      )
      expect(convexGoogleCalendars.update).toHaveBeenCalledTimes(2)
      expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
        id: 'cal_1',
        userId: 'new_user',
      })
      expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
        id: 'cal_2',
        userId: 'new_user',
      })
    })

    it('skips calendar rewrite when ownership did not change', async () => {
      vi.mocked(convexGoogleAccounts.findByUserAndEmail).mockResolvedValue({
        _id: 'acc_1',
        userId: 'same_user',
        accountEmail: 'a@b.com',
        refresh_token: 'tok',
        scope: 'calendar',
        isLegacyOnly: true,
      } as any)
      vi.mocked(convexGoogleAccounts.update).mockResolvedValue({
        _id: 'acc_1',
        userId: 'same_user',
      } as any)

      await run(createOrUpdateGoogleEventAccountE('same_user', 'tok', 'calendar'))

      expect(convexGoogleCalendars.listByGoogleAccountId).not.toHaveBeenCalled()
      expect(convexGoogleCalendars.update).not.toHaveBeenCalled()
    })

    it('does not rewrite calendars already on the new userId', async () => {
      vi.mocked(convexGoogleAccounts.findByUserAndEmail).mockResolvedValue({
        _id: 'acc_1',
        userId: 'old_user',
        accountEmail: 'a@b.com',
        refresh_token: 'old_tok',
        scope: 'calendar',
        isLegacyOnly: true,
      } as any)
      vi.mocked(convexGoogleAccounts.update).mockResolvedValue({
        _id: 'acc_1',
        userId: 'new_user',
      } as any)
      vi.mocked(convexGoogleCalendars.listByGoogleAccountId).mockResolvedValue([
        { _id: 'cal_1', userId: 'new_user', googleAccountId: 'acc_1' },
        { _id: 'cal_2', userId: 'old_user', googleAccountId: 'acc_1' },
      ] as any)
      vi.mocked(convexGoogleCalendars.update).mockResolvedValue({
        _id: 'cal_2',
      } as any)

      await run(createOrUpdateGoogleEventAccountE('new_user', 'tok', 'calendar'))

      expect(convexGoogleCalendars.update).toHaveBeenCalledTimes(1)
      expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
        id: 'cal_2',
        userId: 'new_user',
      })
    })
  })
})
