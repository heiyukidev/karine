import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Effect } from 'effect'
import { get } from 'lodash'
import { ConvexLookupError, GoogleNotFoundError, ValidationError } from '../../lib/effect/errors'

const {
  mockListGoogleAccountsE,
  mockPatchCalendarSyncE,
  mockResyncCalendarE,
  mockClerkGetUser,
  mockExchangeCode,
  mockRequestWatch,
  mockConvex,
} = vi.hoisted(() => ({
  mockListGoogleAccountsE: vi.fn(),
  mockPatchCalendarSyncE: vi.fn(),
  mockResyncCalendarE: vi.fn(),
  mockClerkGetUser: vi.fn(),
  mockExchangeCode: vi.fn(),
  mockRequestWatch: vi.fn(),
  mockConvex: {
    convexUsers: { getById: vi.fn() },
    convexGoogleAccounts: {
      findByUserAndEmail: vi.fn(),
      update: vi.fn(),
      findByAccountEmail: vi.fn(),
      upsert: vi.fn(),
    },
  },
}))

vi.mock('../../lib/effect/layers', async () => {
  const { Effect: E, Layer } = await import('effect')
  const { GoogleAuthService } = await import('../../lib/effect/services/GoogleAuthService.js')
  const { GoogleBackgroundSync } = await import('../../lib/effect/services/GoogleBackgroundSync.js')
  return {
    MainLive: Layer.mergeAll(
      Layer.succeed(GoogleAuthService, {
        getAccessToken: () => E.succeed('test-token'),
        exchangeCode: (code: string) =>
          E.sync(() => {
            mockExchangeCode(code)
            return { refreshToken: 'rt_1', scope: 'https://www.googleapis.com/auth/calendar.readonly' }
          }),
        getUserInfo: () => E.succeed({ email: 'victim@test.com' }),
      }),
      Layer.succeed(GoogleBackgroundSync, {
        requestWatch: (user: unknown) => E.sync(() => mockRequestWatch(user)),
        requestEventSync: () => E.void,
      }),
    ),
  }
})

vi.mock('../../modules/convex', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../modules/convex')>()),
  ...mockConvex,
}))

vi.mock('express', () => ({
  Router: () => ({
    get: vi.fn(),
    patch: vi.fn(),
    post: vi.fn(),
  }),
}))

vi.mock('@clerk/backend', () => ({
  createClerkClient: vi.fn(() => ({
    users: { getUser: mockClerkGetUser },
  })),
}))

vi.mock('../../modules/logger', () => ({
  default: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}))

vi.mock('../../modules/request-log-context', () => ({
  setLogContext: vi.fn(),
}))

vi.mock('../../lib/effect/pipelines/google-events-settings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/effect/pipelines/google-events-settings')>()
  return {
    ...actual,
    listGoogleAccountsE: mockListGoogleAccountsE,
    patchCalendarSyncE: mockPatchCalendarSyncE,
    resyncCalendarE: mockResyncCalendarE,
  }
})

import router, { googleCalendarIngressRouter } from './googleEvents.router'
import { signOAuthState } from '../../lib/effect/pipelines/google-events-ingress'
import {
  listGoogleAccountsE,
  patchCalendarSyncE,
  resyncCalendarE,
} from '../../lib/effect/pipelines/google-events-settings'
import { setLogContext } from '../../modules/request-log-context'

const getMock = (router as any).get as ReturnType<typeof vi.fn>
const patchMock = (router as any).patch as ReturnType<typeof vi.fn>
const postMock = (router as any).post as ReturnType<typeof vi.fn>
const accountsHandler = get(
  getMock.mock.calls.find((c: unknown[]) => c[0] === '/accounts'),
  '1',
)
const syncHandler = get(
  patchMock.mock.calls.find((c: unknown[]) => c[0] === '/calendars/:calendarId/sync'),
  '1',
)
const resyncHandler = get(
  postMock.mock.calls.find((c: unknown[]) => c[0] === '/calendars/:calendarId/resync'),
  '1',
)

const makeRes = () => {
  const jsonFn = vi.fn()
  const statusFn = vi.fn().mockReturnValue({ json: jsonFn })
  return { status: statusFn, json: jsonFn, _json: jsonFn, _status: statusFn }
}

const authUser = {
  id: 'convex_xyz',
  clerkId: 'clerk_1',
  email: 'test@test.com',
  firstName: 'Test',
  lastName: 'User',
}

const groupedAccountsFixture = [
  {
    _id: 'acc_1',
    userId: 'convex_xyz',
    accountEmail: 'a@b.com',
    calendars: [
      { _id: 'cal_1', calendarId: 'primary', calendarName: 'Primary' },
      { _id: 'cal_2', calendarId: 'work', calendarName: 'Work' },
    ],
  },
]

describe('GET /accounts', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns 401 when user is not authenticated', async () => {
    expect(accountsHandler).toBeDefined()
    const req = { user: undefined }
    const res = makeRes()
    await accountsHandler(req, res)
    expect(res._status).toHaveBeenCalledWith(401)
    expect(listGoogleAccountsE).not.toHaveBeenCalled()
  })

  it('returns 503 when listGoogleAccountsE fails with ConvexLookupError', async () => {
    vi.mocked(listGoogleAccountsE).mockReturnValue(
      Effect.fail(
        new ConvexLookupError({
          operation: 'googleAccounts.listByUserId',
          entityId: 'convex_xyz',
          message: 'Calendar data temporarily unavailable',
        }),
      ) as unknown as ReturnType<typeof listGoogleAccountsE>,
    )

    const req = { user: authUser }
    const res = makeRes()
    await accountsHandler(req, res)
    expect(res._status).toHaveBeenCalledWith(503)
  })

  it('returns 200 with body when listGoogleAccountsE succeeds', async () => {
    vi.mocked(listGoogleAccountsE).mockReturnValue(
      Effect.succeed(groupedAccountsFixture) as unknown as ReturnType<typeof listGoogleAccountsE>,
    )

    const req = { user: authUser }
    const res = makeRes()
    await accountsHandler(req, res)

    expect(listGoogleAccountsE).toHaveBeenCalledWith('convex_xyz')
    expect(res.json).toHaveBeenCalledWith(groupedAccountsFixture)
  })

  it('returns empty array when listGoogleAccountsE succeeds with no Connected Accounts', async () => {
    vi.mocked(listGoogleAccountsE).mockReturnValue(
      Effect.succeed([]) as unknown as ReturnType<typeof listGoogleAccountsE>,
    )

    const req = { user: authUser }
    const res = makeRes()
    await accountsHandler(req, res)

    expect(res.json).toHaveBeenCalledWith([])
  })
})

describe('PATCH /calendars/:calendarId/sync', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns 401 when user is not authenticated', async () => {
    expect(syncHandler).toBeDefined()
    const req = {
      user: undefined,
      params: { calendarId: 'cal_1' },
      body: { isSyncActive: true },
    }
    const res = makeRes()
    await syncHandler(req, res)
    expect(res._status).toHaveBeenCalledWith(401)
    expect(patchCalendarSyncE).not.toHaveBeenCalled()
  })

  it('returns 404 when patchCalendarSyncE fails with GoogleNotFoundError', async () => {
    vi.mocked(patchCalendarSyncE).mockReturnValue(
      Effect.fail(new GoogleNotFoundError({ resourceId: 'cal_missing' })) as unknown as ReturnType<
        typeof patchCalendarSyncE
      >,
    )

    const req = {
      user: authUser,
      params: { calendarId: 'cal_missing' },
      body: { isSyncActive: true },
    }
    const res = makeRes()
    await syncHandler(req, res)
    expect(res._status).toHaveBeenCalledWith(404)
  })

  it('returns 403 when patchCalendarSyncE fails with List access ValidationError', async () => {
    vi.mocked(patchCalendarSyncE).mockReturnValue(
      Effect.fail(
        new ValidationError({
          message: 'You do not have access to this team',
          field: 'targetTeamId',
        }),
      ) as unknown as ReturnType<typeof patchCalendarSyncE>,
    )

    const req = {
      user: authUser,
      params: { calendarId: 'cal_1' },
      body: { targetTeamId: 'team_1' },
    }
    const res = makeRes()
    await syncHandler(req, res)
    expect(res._status).toHaveBeenCalledWith(403)
  })

  it('returns 503 when patchCalendarSyncE fails with target List persist ConvexLookupError', async () => {
    vi.mocked(patchCalendarSyncE).mockReturnValue(
      Effect.fail(
        new ConvexLookupError({
          operation: 'googleCalendars.update.targetTeam',
          entityId: 'cal_1',
        }),
      ) as unknown as ReturnType<typeof patchCalendarSyncE>,
    )

    const req = {
      user: authUser,
      params: { calendarId: 'cal_1' },
      body: { targetTeamId: 'team_2' },
    }
    const res = makeRes()
    await syncHandler(req, res)

    expect(res._status).toHaveBeenCalledWith(503)
    expect(res._json).toHaveBeenCalledWith(
      expect.objectContaining({
        errors: [expect.objectContaining({ field: 'targetTeamId' })],
      }),
    )
  })

  it('returns 503 when patchCalendarSyncE fails with Task reassign ConvexLookupError', async () => {
    vi.mocked(patchCalendarSyncE).mockReturnValue(
      Effect.fail(
        new ConvexLookupError({
          operation: 'tasks.reassignCalendarTasks',
          entityId: 'cal_1',
        }),
      ) as unknown as ReturnType<typeof patchCalendarSyncE>,
    )

    const req = {
      user: authUser,
      params: { calendarId: 'cal_1' },
      body: { targetTeamId: 'team_2' },
    }
    const res = makeRes()
    await syncHandler(req, res)

    expect(res._status).toHaveBeenCalledWith(503)
    expect(res._json).toHaveBeenCalledWith(
      expect.objectContaining({
        errors: [expect.objectContaining({ field: 'targetTeamId' })],
      }),
    )
  })

  it('returns 200 and logs sync fields when patchCalendarSyncE succeeds', async () => {
    const result = {
      _id: 'cal_1',
      userId: 'convex_xyz',
      calendarId: 'primary',
      isSyncActive: true,
      targetTeamId: 'team_2',
      migratedFutureCalendarTasks: 5,
    }
    vi.mocked(patchCalendarSyncE).mockReturnValue(
      Effect.succeed(result) as unknown as ReturnType<typeof patchCalendarSyncE>,
    )

    const req = {
      user: authUser,
      params: { calendarId: 'cal_1' },
      body: { isSyncActive: true, targetTeamId: 'team_2' },
    }
    const res = makeRes()
    await syncHandler(req, res)

    expect(patchCalendarSyncE).toHaveBeenCalledWith(
      'convex_xyz',
      expect.objectContaining({ id: 'convex_xyz', clerkId: 'clerk_1' }),
      'cal_1',
      req.body,
    )
    expect(res._status).toHaveBeenCalledWith(200)
    expect(res._json).toHaveBeenCalledWith(result)
    expect(setLogContext).toHaveBeenCalledWith(
      req,
      expect.objectContaining({
        target_team_id: 'team_2',
        is_sync_active: true,
        migrated_future_calendar_tasks: 5,
      }),
    )
  })
})

describe('POST /calendars/:calendarId/resync', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('handler is registered', () => {
    expect(resyncHandler).toBeDefined()
  })

  it('returns 401 when not authenticated', async () => {
    const req = {
      user: undefined,
      params: { calendarId: 'cal_1' },
    }
    const res = makeRes()
    await resyncHandler(req, res)
    expect(res._status).toHaveBeenCalledWith(401)
    expect(resyncCalendarE).not.toHaveBeenCalled()
  })

  it('returns 403 when clerkId is missing', async () => {
    const req = {
      user: { id: 'convex_xyz', email: 'test@test.com' },
      params: { calendarId: 'cal_1' },
    }
    const res = makeRes()
    await resyncHandler(req, res)
    expect(res._status).toHaveBeenCalledWith(403)
    expect(resyncCalendarE).not.toHaveBeenCalled()
  })

  it('returns 403 when the user is not a developer', async () => {
    mockClerkGetUser.mockResolvedValueOnce({ publicMetadata: {} })

    const req = {
      user: authUser,
      params: { calendarId: 'cal_1' },
    }
    const res = makeRes()
    await resyncHandler(req, res)
    expect(res._status).toHaveBeenCalledWith(403)
    expect(resyncCalendarE).not.toHaveBeenCalled()
  })

  it('returns 404 when resyncCalendarE fails with GoogleNotFoundError', async () => {
    mockClerkGetUser.mockResolvedValueOnce({ publicMetadata: { 'is-developer': true } })
    vi.mocked(resyncCalendarE).mockReturnValue(
      Effect.fail(new GoogleNotFoundError({ resourceId: 'cal_missing' })) as unknown as ReturnType<
        typeof resyncCalendarE
      >,
    )

    const req = {
      user: authUser,
      params: { calendarId: 'cal_missing' },
    }
    const res = makeRes()
    await resyncHandler(req, res)
    expect(res._status).toHaveBeenCalledWith(404)
  })

  it('returns 400 when resyncCalendarE fails because Google Event sync is not active', async () => {
    mockClerkGetUser.mockResolvedValueOnce({ publicMetadata: { 'is-developer': true } })
    vi.mocked(resyncCalendarE).mockReturnValue(
      Effect.fail(
        new ValidationError({
          message: 'Calendar sync is not active',
          field: 'calendar',
        }),
      ) as unknown as ReturnType<typeof resyncCalendarE>,
    )

    const req = {
      user: authUser,
      params: { calendarId: 'cal_1' },
    }
    const res = makeRes()
    await resyncHandler(req, res)
    expect(res._status).toHaveBeenCalledWith(400)
  })

  it('returns 200 when resyncCalendarE succeeds', async () => {
    mockClerkGetUser.mockResolvedValueOnce({ publicMetadata: { 'is-developer': true } })
    vi.mocked(resyncCalendarE).mockReturnValue(
      Effect.succeed({ message: 'Resync triggered successfully' }) as unknown as ReturnType<typeof resyncCalendarE>,
    )

    const req = {
      user: authUser,
      params: { calendarId: 'cal_1' },
    }
    const res = makeRes()
    await resyncHandler(req, res)

    expect(resyncCalendarE).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'convex_xyz', clerkId: 'clerk_1' }),
      'cal_1',
    )
    expect(res._status).toHaveBeenCalledWith(200)
    expect(res._json).toHaveBeenCalledWith({ message: 'Resync triggered successfully' })
  })
})

describe('POST /integrations/calendar/complete', () => {
  const ingressPost = (googleCalendarIngressRouter as any).post as ReturnType<typeof vi.fn>
  const ingressGet = (googleCalendarIngressRouter as any).get as ReturnType<typeof vi.fn>
  const completeHandler = get(
    ingressPost.mock.calls.find((c: unknown[]) => c[0] === '/complete'),
    '1',
  )
  const callbackHandler = get(
    ingressGet.mock.calls.find((c: unknown[]) => c[0] === '/callback'),
    '1',
  )
  const activeUser = (id: string) => ({ ...authUser, _id: id, id, isActive: true, isBlocked: false })

  beforeEach(() => {
    vi.resetAllMocks()
    process.env.OAUTH_STATE_SECRET = 'test-state-secret'
    mockConvex.convexUsers.getById.mockImplementation(async (id: string) => ({ _id: id, email: 'u@test.com' }))
    mockConvex.convexGoogleAccounts.findByUserAndEmail.mockResolvedValue(null)
    mockConvex.convexGoogleAccounts.findByAccountEmail.mockResolvedValue([])
    mockConvex.convexGoogleAccounts.upsert.mockResolvedValue({ _id: 'acc_new' })
  })

  it('returns 401 when not authenticated', async () => {
    const res = makeRes()
    await completeHandler({ user: undefined, headers: {}, body: { code: 'c', state: 's' } }, res)
    expect(res._status).toHaveBeenCalledWith(401)
    expect(mockExchangeCode).not.toHaveBeenCalled()
  })

  it('returns 403 for a blocked user', async () => {
    const state = signOAuthState('user_a', 'org_1', 'team_1')
    const res = makeRes()
    await completeHandler(
      { user: { ...activeUser('user_a'), isBlocked: true }, headers: {}, body: { code: 'c', state } },
      res,
    )
    expect(res._status).toHaveBeenCalledWith(403)
    expect(mockExchangeCode).not.toHaveBeenCalled()
  })

  it('returns 403 when the state was signed for another user, and saves nothing', async () => {
    const state = signOAuthState('user_a', 'org_1', 'team_1')
    const res = makeRes()
    await completeHandler({ user: activeUser('user_b'), headers: {}, body: { code: 'c', state } }, res)
    expect(res._status).toHaveBeenCalledWith(403)
    expect(mockExchangeCode).not.toHaveBeenCalled()
    expect(mockConvex.convexGoogleAccounts.upsert).not.toHaveBeenCalled()
    expect(mockConvex.convexGoogleAccounts.update).not.toHaveBeenCalled()
    expect(mockRequestWatch).not.toHaveBeenCalled()
  })

  it('links the Google account to the signed-in user who started the link', async () => {
    const state = signOAuthState('user_a', 'org_1', 'team_1')
    const res = makeRes()
    await completeHandler({ user: activeUser('user_a'), headers: {}, body: { code: 'code_1', state } }, res)
    expect(res._status).toHaveBeenCalledWith(200)
    expect(res._json).toHaveBeenCalledWith({ status: 'linked' })
    expect(mockExchangeCode).toHaveBeenCalledWith('code_1')
    expect(mockConvex.convexGoogleAccounts.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user_a', accountEmail: 'victim@test.com', refresh_token: 'rt_1' }),
    )
  })

  it('the callback redirects with google=confirm and never exchanges the code', async () => {
    const state = signOAuthState('user_a', 'org_1', 'team_1')
    const redirect = vi.fn()
    await callbackHandler({ query: { code: 'code_1', state } }, { redirect, headersSent: false })
    const [path, query] = String(get(redirect.mock.calls, '0.0')).split('?')
    expect(path).toMatch(/\/org\/org_1\/teams\/team_1\/settings\/integrations$/)
    const params = new URLSearchParams(query)
    expect(params.get('google')).toBe('confirm')
    expect(params.get('code')).toBe('code_1')
    expect(params.get('state')).toBe(state)
    expect(mockExchangeCode).not.toHaveBeenCalled()
    expect(mockConvex.convexGoogleAccounts.upsert).not.toHaveBeenCalled()
  })
})
