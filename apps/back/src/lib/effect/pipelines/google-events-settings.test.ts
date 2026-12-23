import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Effect, Result, Layer } from 'effect'
import { get } from 'lodash'

vi.mock('../../../modules/convex', () => ({
  convexTeams: {
    getById: vi.fn(),
  },
  convexGoogleAccounts: {
    listByUserId: vi.fn(),
    getById: vi.fn(),
  },
  convexGoogleCalendars: {
    listByUserId: vi.fn(),
    getById: vi.fn(),
    update: vi.fn(),
  },
  convexTasks: {
    reassignCalendarTasks: vi.fn(),
  },
  validateConvexTeamAccess: vi.fn(),
}))

vi.mock('../../../modules/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock('./google-sync-events', async (importOriginal) => {
  const { Effect } = await import('effect')
  const actual = await importOriginal<typeof import('./google-sync-events')>()
  return {
    ...actual,
    syncEventsWithGoogleEventE: vi.fn(() => Effect.void),
  }
})

import {
  convexTeams,
  convexGoogleAccounts,
  convexGoogleCalendars,
  convexTasks,
  validateConvexTeamAccess,
} from '../../../modules/convex'
import { syncEventsWithGoogleEventE } from './google-sync-events'
import {
  decodeUpdateCalendarBody,
  listGoogleAccountsE,
  patchCalendarResolveError,
  patchCalendarSyncE,
  reassignFutureCalendarTasksForCalendarE,
  resyncCalendarE,
} from './google-events-settings'
import { ConvexLookupError, GoogleNotFoundError } from '../errors'
import { GoogleBackgroundSync } from '../services/GoogleBackgroundSync'
import type { ConvexGoogleAccount, ConvexGoogleCalendar } from '../../../modules/convex'
import type { SyncUser } from './google-sync-events'

type RecordedEventSync = {
  user: SyncUser
  googleAccount: ConvexGoogleAccount
  googleCalendar: ConvexGoogleCalendar
  syncToken: string
}

const recordedEventSyncs: RecordedEventSync[] = []

const TestGoogleBackgroundSync = Layer.succeed(GoogleBackgroundSync, {
  requestWatch: () => Effect.void,
  requestEventSync: (user, googleAccount, googleCalendar, syncToken) =>
    Effect.sync(() => {
      recordedEventSyncs.push({ user, googleAccount, googleCalendar, syncToken })
    }),
})

const run = <A, E, R = never>(effect: Effect.Effect<A, E, R>) =>
  Effect.runPromise(Effect.provide(effect, TestGoogleBackgroundSync) as Effect.Effect<A, E>)

const user = { id: 'convex_xyz', clerkId: 'clerk_1', email: 'test@test.com' }

describe('google-events-settings', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    recordedEventSyncs.length = 0
    vi.mocked(convexTasks.reassignCalendarTasks).mockResolvedValue(0)
    vi.mocked(syncEventsWithGoogleEventE).mockImplementation(() => Effect.void)
  })

  describe('decodeUpdateCalendarBody', () => {
    it('fails when neither isSyncActive nor targetTeamId is present', async () => {
      await expect(run(decodeUpdateCalendarBody({}))).rejects.toMatchObject({
        message: 'At least one field (isSyncActive or targetTeamId) is required',
      })
    })

    it('succeeds when isSyncActive is present', async () => {
      const parsed = await run(decodeUpdateCalendarBody({ isSyncActive: true }))
      expect(parsed).toEqual({ isSyncActive: true })
    })
  })

  describe('patchCalendarResolveError', () => {
    it('maps target team persist failure', () => {
      expect(
        patchCalendarResolveError(
          new ConvexLookupError({
            operation: 'googleCalendars.update.targetTeam',
            entityId: 'cal_1',
          }),
        ),
      ).toEqual({
        field: 'targetTeamId',
        status: 503,
        message: 'Failed to persist target team update. Please try again later.',
      })
    })

    it('maps task reassign failure', () => {
      expect(
        patchCalendarResolveError(
          new ConvexLookupError({
            operation: 'tasks.reassignCalendarTasks',
            entityId: 'cal_1',
          }),
        ),
      ).toMatchObject({ field: 'targetTeamId', status: 503 })
    })

    it('returns undefined for other errors', () => {
      expect(patchCalendarResolveError(new GoogleNotFoundError({ resourceId: 'cal_1' }))).toBeUndefined()
    })
  })

  describe('listGoogleAccountsE', () => {
    it('fails when Convex returns null', async () => {
      vi.mocked(convexGoogleAccounts.listByUserId).mockResolvedValueOnce(null)
      vi.mocked(convexGoogleCalendars.listByUserId).mockResolvedValueOnce(null)
      await expect(run(listGoogleAccountsE('convex_xyz'))).rejects.toMatchObject({
        message: 'Calendar data temporarily unavailable',
      })
    })

    it('groups calendars and reports missing calendar.readonly scope', async () => {
      vi.mocked(convexGoogleAccounts.listByUserId).mockResolvedValueOnce([
        {
          _id: 'acc_1',
          userId: 'convex_xyz',
          accountEmail: 'a@b.com',
          refresh_token: 'r',
          scope: 's',
          isLegacyOnly: false,
        },
      ] as any)
      vi.mocked(convexGoogleCalendars.listByUserId).mockResolvedValueOnce([
        {
          _id: 'cal_1',
          googleAccountId: 'acc_1',
          userId: 'convex_xyz',
          calendarId: 'primary',
        },
      ] as any)

      const result = await run(listGoogleAccountsE('convex_xyz'))
      expect(result).toEqual([
        expect.objectContaining({
          _id: 'acc_1',
          grantedScopes: ['s'],
          missingRequiredScopes: ['https://www.googleapis.com/auth/calendar.readonly'],
          isProperlyConnected: false,
          calendars: [expect.objectContaining({ calendarId: 'primary' })],
        }),
      ])
      expect(result[0]).not.toHaveProperty('refresh_token')
    })
  })

  describe('reassignFutureCalendarTasksForCalendarE', () => {
    it('returns the reassigned count', async () => {
      vi.mocked(convexTasks.reassignCalendarTasks).mockResolvedValueOnce(4)
      const count = await run(
        reassignFutureCalendarTasksForCalendarE('convex_xyz', 'primary', 'team_2', undefined, 'cal_1'),
      )
      expect(count).toBe(4)
      expect(convexTasks.reassignCalendarTasks).toHaveBeenCalledWith({
        ownerId: 'convex_xyz',
        fallbackOwnerId: undefined,
        calendarId: 'primary',
        targetTeamId: 'team_2',
        googleCalendarId: 'cal_1',
      })
    })

    it('fails when Convex returns null', async () => {
      vi.mocked(convexTasks.reassignCalendarTasks).mockResolvedValueOnce(null)
      await expect(
        run(reassignFutureCalendarTasksForCalendarE('convex_xyz', 'primary', 'team_2')),
      ).rejects.toMatchObject({
        message: 'Convex reassignCalendarTasks unavailable — aborting reassignment',
      })
    })
  })

  describe('patchCalendarSyncE', () => {
    it('fails with GoogleNotFoundError when calendar is missing', async () => {
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce(null)
      const result = await run(
        Effect.result(patchCalendarSyncE('convex_xyz', user, 'cal_missing', { isSyncActive: true })),
      )
      expect(Result.isFailure(result)).toBe(true)
      if (Result.isFailure(result)) {
        expect(result.failure._tag).toBe('GoogleNotFoundError')
      }
    })

    it('fails with GoogleNotFoundError when calendar belongs to another user', async () => {
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce({
        _id: 'cal_1',
        userId: 'other_user',
        calendarId: 'primary',
      } as any)
      const result = await run(Effect.result(patchCalendarSyncE('convex_xyz', user, 'cal_1', { isSyncActive: true })))
      expect(Result.isFailure(result)).toBe(true)
      if (Result.isFailure(result)) {
        expect(result.failure._tag).toBe('GoogleNotFoundError')
      }
    })

    it('fails with ValidationError when List access is denied', async () => {
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce({
        _id: 'cal_1',
        userId: 'convex_xyz',
        calendarId: 'primary',
        googleAccountId: 'acc_1',
      } as any)
      vi.mocked(convexTeams.getById).mockResolvedValueOnce({
        _id: 'team_1',
        ownerIds: ['other_user'],
        memberIds: [],
        isActive: true,
      } as any)
      vi.mocked(validateConvexTeamAccess).mockReturnValueOnce(false)

      await expect(
        run(patchCalendarSyncE('convex_xyz', user, 'cal_1', { targetTeamId: 'team_1' })),
      ).rejects.toMatchObject({
        message: 'You do not have access to this team',
      })
    })

    it('rolls back target List when Task reassign returns null', async () => {
      const updatedCal = {
        _id: 'cal_1',
        userId: 'convex_xyz',
        calendarId: 'primary',
        googleAccountId: 'acc_1',
        targetTeamId: 'team_2',
      }
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce({
        _id: 'cal_1',
        userId: 'convex_xyz',
        calendarId: 'primary',
        googleAccountId: 'acc_1',
        targetTeamId: 'old_team',
      } as any)
      vi.mocked(convexTeams.getById).mockResolvedValueOnce({
        _id: 'team_2',
        ownerIds: ['convex_xyz'],
        memberIds: [],
        isActive: true,
      } as any)
      vi.mocked(validateConvexTeamAccess).mockReturnValueOnce(true)
      vi.mocked(convexGoogleCalendars.update)
        .mockResolvedValueOnce(updatedCal as any)
        .mockResolvedValueOnce({ ...updatedCal, targetTeamId: 'old_team' } as any)
      vi.mocked(convexTasks.reassignCalendarTasks).mockResolvedValueOnce(null)

      await expect(
        run(patchCalendarSyncE('convex_xyz', user, 'cal_1', { targetTeamId: 'team_2' })),
      ).rejects.toMatchObject({
        message: 'Failed to reassign calendar tasks. Please try again later.',
      })
      expect(convexGoogleCalendars.update).toHaveBeenNthCalledWith(1, {
        id: 'cal_1',
        targetTeamId: 'team_2',
      })
      expect(convexGoogleCalendars.update).toHaveBeenNthCalledWith(2, {
        id: 'cal_1',
        targetTeamId: 'old_team',
      })
    })

    it('persists calendar before reassigning Tasks', async () => {
      const updatedCal = {
        _id: 'cal_1',
        userId: 'convex_xyz',
        calendarId: 'primary',
        googleAccountId: 'acc_1',
        targetTeamId: 'team_2',
        isSyncActive: true,
      }
      vi.mocked(convexGoogleCalendars.getById)
        .mockResolvedValueOnce({
          _id: 'cal_1',
          userId: 'convex_xyz',
          calendarId: 'primary',
          googleAccountId: 'acc_1',
          targetTeamId: 'old_team',
          isSyncActive: true,
        } as any)
        .mockResolvedValueOnce(updatedCal as any)
      vi.mocked(convexTeams.getById).mockResolvedValueOnce({
        _id: 'team_2',
        ownerIds: ['convex_xyz'],
        memberIds: [],
        isActive: true,
      } as any)
      vi.mocked(validateConvexTeamAccess).mockReturnValueOnce(true)

      const callOrder: string[] = []
      vi.mocked(convexGoogleCalendars.update).mockImplementationOnce(async () => {
        callOrder.push('calendar_update')
        return updatedCal as any
      })
      vi.mocked(convexTasks.reassignCalendarTasks).mockImplementationOnce(async () => {
        callOrder.push('reassign_tasks')
        return 5
      })

      const result = await run(patchCalendarSyncE('convex_xyz', user, 'cal_1', { targetTeamId: 'team_2' }))
      expect(callOrder).toEqual(['calendar_update', 'reassign_tasks'])
      expect(result.migratedFutureCalendarTasks).toBe(5)
    })

    it('records requestEventSync when isSyncActive is re-enabled false→true', async () => {
      const inactiveCal = {
        _id: 'cal_1',
        userId: 'convex_xyz',
        calendarId: 'primary',
        googleAccountId: 'acc_1',
        isSyncActive: false,
        syncToken: 'tok_reenable',
      }
      const enabledCal = { ...inactiveCal, isSyncActive: true }
      const googleAccount = {
        _id: 'acc_1',
        refresh_token: 'r',
        userId: 'convex_xyz',
        accountEmail: 'a@b.com',
        scope: 'calendar',
        isLegacyOnly: false,
      }
      vi.mocked(convexGoogleCalendars.getById)
        .mockResolvedValueOnce(inactiveCal as any)
        .mockResolvedValueOnce(enabledCal as any)
      vi.mocked(convexGoogleCalendars.update).mockResolvedValueOnce(enabledCal as any)
      vi.mocked(convexGoogleAccounts.getById).mockResolvedValueOnce(googleAccount as any)

      const result = await run(patchCalendarSyncE('convex_xyz', user, 'cal_1', { isSyncActive: true }))

      expect(get(result, '_id')).toBe('cal_1')
      expect(syncEventsWithGoogleEventE).not.toHaveBeenCalled()
      expect(recordedEventSyncs).toHaveLength(1)
      expect(get(recordedEventSyncs, '0.user.id')).toBe('convex_xyz')
      expect(get(recordedEventSyncs, '0.googleCalendar._id')).toBe('cal_1')
      expect(get(recordedEventSyncs, '0.googleAccount._id')).toBe('acc_1')
      expect(get(recordedEventSyncs, '0.syncToken')).toBe('tok_reenable')
    })

    it('does not record requestEventSync when PATCH does not re-enable sync', async () => {
      const activeCal = {
        _id: 'cal_1',
        userId: 'convex_xyz',
        calendarId: 'primary',
        googleAccountId: 'acc_1',
        isSyncActive: true,
        syncToken: 'tok_active',
      }
      vi.mocked(convexGoogleCalendars.getById)
        .mockResolvedValueOnce(activeCal as any)
        .mockResolvedValueOnce(activeCal as any)
      vi.mocked(convexGoogleCalendars.update).mockResolvedValueOnce(activeCal as any)

      await run(patchCalendarSyncE('convex_xyz', user, 'cal_1', { isSyncActive: true }))

      expect(recordedEventSyncs).toHaveLength(0)
      expect(syncEventsWithGoogleEventE).not.toHaveBeenCalled()
    })
  })

  describe('resyncCalendarE', () => {
    it('fails when calendar sync is not active', async () => {
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce({
        _id: 'cal_1',
        userId: 'convex_xyz',
        calendarId: 'primary',
        googleAccountId: 'acct_1',
        isSyncActive: false,
      } as any)
      await expect(run(resyncCalendarE(user, 'cal_1'))).rejects.toMatchObject({
        message: 'Calendar sync is not active',
      })
    })

    it('triggers sync on success', async () => {
      vi.mocked(convexGoogleCalendars.getById).mockResolvedValueOnce({
        _id: 'cal_1',
        userId: 'convex_xyz',
        calendarId: 'primary',
        googleAccountId: 'acct_1',
        isSyncActive: true,
        syncToken: 'tok_123',
      } as any)
      vi.mocked(convexGoogleAccounts.getById).mockResolvedValueOnce({
        _id: 'acct_1',
        refresh_token: 'r',
        userId: 'convex_xyz',
        accountEmail: 'a@b.com',
        scope: 'calendar',
        isLegacyOnly: false,
      } as any)

      const result = await run(resyncCalendarE(user, 'cal_1'))
      expect(result).toEqual({ message: 'Resync triggered successfully' })
      expect(syncEventsWithGoogleEventE).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'convex_xyz' }),
        expect.objectContaining({ _id: 'acct_1' }),
        expect.objectContaining({ _id: 'cal_1' }),
        'tok_123',
      )
    })
  })
})
