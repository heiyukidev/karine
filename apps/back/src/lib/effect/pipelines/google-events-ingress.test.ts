import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Cause, Effect, Exit, Layer, Option } from 'effect'
import { get, includes, split } from 'lodash'
import { GoogleAuthError, WebhookError } from '../errors'
import { GoogleAuthService } from '../services/GoogleAuthService'
import { QStashService } from '../services/QStashService'
import { GoogleBackgroundSync } from '../services/GoogleBackgroundSync'
import type { SyncUser } from './google-sync-events'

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

vi.mock('../../../modules/convex', () => ({
  convexUsers: { getById: vi.fn() },
  convexGoogleAccounts: {
    findByUserAndEmail: vi.fn(),
    update: vi.fn(),
    findByAccountEmail: vi.fn(),
    upsert: vi.fn(),
  },
  convexGoogleCalendars: {
    listByGoogleAccountId: vi.fn(),
    update: vi.fn(),
  },
}))

import * as constants from '../../../constants'
import { convexGoogleAccounts, convexGoogleCalendars, convexUsers } from '../../../modules/convex'
import {
  buildConnectedAccountAuthUrl,
  completeCalendarLinkE,
  createOrUpdateGoogleEventAccountE,
  oauthCallbackE,
  signOAuthState,
  verifyQstashSignatureE,
} from './google-events-ingress'

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly'

const defaultExchange = (_code: string): Effect.Effect<{ refreshToken: string; scope: string }, GoogleAuthError> =>
  Effect.succeed({ refreshToken: 'rt_1', scope: CALENDAR_SCOPE })

const exchangeCode = vi.fn(defaultExchange)

const TestGoogleAuthService = Layer.succeed(GoogleAuthService, {
  getAccessToken: () => Effect.succeed('test-token'),
  exchangeCode: (code) => exchangeCode(code),
  getUserInfo: () => Effect.succeed({ email: 'user@test.com' }),
})

const verifySignature = vi.fn((_params?: unknown): Effect.Effect<void, WebhookError> => Effect.succeed(void 0))

const TestQStashService = Layer.succeed(QStashService, {
  publishSyncEvent: () => Effect.succeed(void 0),
  publishSyncWithNextToken: () => Effect.succeed(void 0),
  verifySignature: (params) => verifySignature(params),
})

const recordedWatches: SyncUser[] = []

const TestGoogleBackgroundSync = Layer.succeed(GoogleBackgroundSync, {
  requestWatch: (user) =>
    Effect.sync(() => {
      recordedWatches.push(user)
    }),
  requestEventSync: () => Effect.void,
})

const TestLayer = Layer.mergeAll(TestGoogleAuthService, TestQStashService, TestGoogleBackgroundSync)

const run = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.runPromise(Effect.provide(effect, TestLayer) as Effect.Effect<A, E>)

const convexUser = {
  _id: 'user_1',
  clerkId: 'clerk_1',
  email: 'user@test.com',
}

const existingAccount = {
  _id: 'acc_1',
  userId: 'user_1',
  accountEmail: 'user@test.com',
  refresh_token: 'old_tok',
  scope: 'calendar',
  isLegacyOnly: true,
}

describe('google-events-ingress', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    recordedWatches.length = 0
    verifySignature.mockImplementation(() => Effect.succeed(void 0))
    exchangeCode.mockImplementation(defaultExchange)
    vi.mocked(convexGoogleAccounts.findByUserAndEmail).mockResolvedValue(null as any)
    vi.mocked(convexGoogleAccounts.findByAccountEmail).mockResolvedValue([] as any)
    vi.mocked(convexGoogleAccounts.upsert).mockResolvedValue({ _id: 'new_acc' } as any)
  })

  describe('signOAuthState', () => {
    it('signs userId.orgId.teamId.exp.sig with a 10-minute TTL', () => {
      const before = Date.now()
      const state = signOAuthState('user_1', 'org_1', 'team_1')
      const parts = state.split('.')
      expect(parts).toHaveLength(5)
      expect(get(parts, 0)).toBe('user_1')
      expect(get(parts, 1)).toBe('org_1')
      expect(get(parts, 2)).toBe('team_1')
      const exp = Number(get(parts, 3))
      expect(exp).toBeGreaterThan(before)
      expect(exp).toBeLessThanOrEqual(before + 10 * 60 * 1000 + 50)
      expect(get(parts, 4)).toMatch(/^[a-f0-9]{64}$/)
    })
  })

  describe('buildConnectedAccountAuthUrl', () => {
    const CALENDAR_READONLY_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly'

    it('builds the Google OAuth URL with signed state and calendar.readonly', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-03-01T12:00:00Z'))
      const url = await Effect.runPromise(
        buildConnectedAccountAuthUrl({
          userId: 'user_1',
          orgId: 'org_1',
          teamId: 'team_1',
        }),
      )
      const expectedState = signOAuthState('user_1', 'org_1', 'team_1')
      vi.useRealTimers()

      const parsed = new URL(url)
      expect(parsed.origin + parsed.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
      expect(parsed.searchParams.get('client_id')).toBe('test-client-id')
      expect(parsed.searchParams.get('redirect_uri')).toBe('https://api.example.com/v1/integrations/calendar/callback')
      expect(parsed.searchParams.get('response_type')).toBe('code')
      expect(parsed.searchParams.get('access_type')).toBe('offline')
      expect(parsed.searchParams.get('prompt')).toBe('consent')
      expect(parsed.searchParams.get('state')).toBe(expectedState)
      expect(includes(split(parsed.searchParams.get('scope') ?? '', ' '), CALENDAR_READONLY_SCOPE)).toBe(true)
      expect(parsed.searchParams.get('login_hint')).toBeNull()
    })

    it('appends login_hint when present', async () => {
      const url = await Effect.runPromise(
        buildConnectedAccountAuthUrl({
          userId: 'user_1',
          orgId: 'org_1',
          teamId: 'team_1',
          loginHint: 'hint@example.com',
        }),
      )
      const parsed = new URL(url)
      expect(parsed.searchParams.get('login_hint')).toBe('hint@example.com')
    })

    it('fails with a tagged error when Google client id or redirect URL is missing', async () => {
      const originalClientId = constants.__google_client_id__
      const originalRedirect = constants.__google_redirect_url__
      ;(constants as { __google_client_id__: string | undefined }).__google_client_id__ = undefined
      ;(constants as { __google_redirect_url__: string | undefined }).__google_redirect_url__ = undefined
      try {
        const exit = await Effect.runPromiseExit(
          buildConnectedAccountAuthUrl({
            userId: 'user_1',
            orgId: 'org_1',
            teamId: 'team_1',
          }),
        )
        expect(Exit.isFailure(exit)).toBe(true)
        if (!Exit.isFailure(exit)) return
        const err = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
        expect(get(err, '_tag')).toBe('GoogleAuthError')
      } finally {
        ;(constants as { __google_client_id__: string | undefined }).__google_client_id__ = originalClientId
        ;(constants as { __google_redirect_url__: string | undefined }).__google_redirect_url__ = originalRedirect
      }
    })
  })

  describe('verifyQstashSignatureE', () => {
    it('fails when the signature is missing', async () => {
      const exit = await Effect.runPromiseExit(
        Effect.provide(verifyQstashSignatureE(undefined, '{"ok":true}'), TestLayer) as Effect.Effect<void, unknown>,
      )
      expect(Exit.isFailure(exit)).toBe(true)
      if (!Exit.isFailure(exit)) return
      const err = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
      expect(get(err, '_tag')).toBe('WebhookError')
      expect(get(err, 'reason')).toBe('missing_signature')
      expect(verifySignature).not.toHaveBeenCalled()
    })

    it('fails when the QStash adapter rejects', async () => {
      verifySignature.mockImplementation(() => Effect.fail(new WebhookError({ reason: 'invalid_signature' })))
      const exit = await Effect.runPromiseExit(
        Effect.provide(verifyQstashSignatureE('sig_bad', '{"ok":true}'), TestLayer) as Effect.Effect<void, unknown>,
      )
      expect(Exit.isFailure(exit)).toBe(true)
      if (!Exit.isFailure(exit)) return
      const err = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
      expect(get(err, '_tag')).toBe('WebhookError')
      expect(get(err, 'reason')).toBe('invalid_signature')
    })

    it('succeeds when the QStash adapter accepts', async () => {
      await run(verifyQstashSignatureE('sig_ok', '{"ok":true}'))
      expect(verifySignature).toHaveBeenCalledWith({
        signature: 'sig_ok',
        body: '{"ok":true}',
      })
    })
  })

  describe('oauthCallbackE', () => {
    it('returns missing_code when code is absent', async () => {
      const url = await run(oauthCallbackE(undefined, 'state'))
      expect(url).toBe('https://app.example.com/settings/integrations?google=error&reason=missing_code')
    })

    it('returns missing_state when state is absent', async () => {
      const url = await run(oauthCallbackE('code', undefined))
      expect(url).toBe('https://app.example.com/settings/integrations?google=error&reason=missing_state')
    })

    it('returns invalid_state when HMAC is tampered', async () => {
      const state = signOAuthState('user_1', 'org_1', 'team_1')
      const tampered = `${state.slice(0, -1)}${state.endsWith('a') ? 'b' : 'a'}`
      const url = await run(oauthCallbackE('code', tampered))
      expect(url).toContain('reason=invalid_state')
    })

    it('returns invalid_state when junk is appended to the HMAC', async () => {
      const state = signOAuthState('user_1', 'org_1', 'team_1')
      const url = await run(oauthCallbackE('code', `${state}x`))
      expect(url).toContain('reason=invalid_state')
    })

    it('returns invalid_state after the 10-minute TTL', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
      const state = signOAuthState('user_1', 'org_1', 'team_1')
      vi.setSystemTime(new Date('2026-01-01T00:11:00Z'))
      const url = await run(oauthCallbackE('code', state))
      vi.useRealTimers()
      expect(url).toContain('reason=invalid_state')
    })

    it('hands code and state to the team integrations page without exchanging or saving anything', async () => {
      const state = signOAuthState('user_1', 'org_1', 'team_1')
      const url = new URL(await run(oauthCallbackE('code/with+chars', state)))
      expect(url.origin + url.pathname).toBe('https://app.example.com/org/org_1/teams/team_1/settings/integrations')
      expect(url.searchParams.get('google')).toBe('confirm')
      expect(url.searchParams.get('code')).toBe('code/with+chars')
      expect(url.searchParams.get('state')).toBe(state)
      expect(exchangeCode).not.toHaveBeenCalled()
      expect(convexGoogleAccounts.upsert).not.toHaveBeenCalled()
      expect(recordedWatches).toEqual([])
    })

    it('falls back to the user integrations page when the state has no org or team', async () => {
      const state = signOAuthState('user_1', '', '')
      const url = new URL(await run(oauthCallbackE('code', state)))
      expect(url.origin + url.pathname).toBe('https://app.example.com/settings/integrations')
      expect(url.searchParams.get('google')).toBe('confirm')
    })
  })

  describe('completeCalendarLinkE', () => {
    it('rejects a state signed for another user as Forbidden without exchanging or saving', async () => {
      const state = signOAuthState('attacker', 'org_1', 'team_1')
      const exit = await Effect.runPromiseExit(
        Effect.provide(completeCalendarLinkE('victim', 'code', state), TestLayer),
      )
      expect(Exit.isFailure(exit)).toBe(true)
      if (!Exit.isFailure(exit)) return
      const err = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
      expect(get(err, '_tag')).toBe('ValidationError')
      expect(get(err, 'field')).toBe('user')
      expect(get(err, 'message')).toBe('Forbidden')
      expect(exchangeCode).not.toHaveBeenCalled()
      expect(convexGoogleAccounts.upsert).not.toHaveBeenCalled()
      expect(convexGoogleAccounts.update).not.toHaveBeenCalled()
      expect(recordedWatches).toEqual([])
    })

    it('returns missing_code, missing_state, and invalid_state errors', async () => {
      const state = signOAuthState('user_1', 'org_1', 'team_1')
      expect(await run(completeCalendarLinkE('user_1', undefined, state))).toEqual({
        status: 'error',
        reason: 'missing_code',
      })
      expect(await run(completeCalendarLinkE('user_1', 'code', undefined))).toEqual({
        status: 'error',
        reason: 'missing_state',
      })
      const tampered = `${state.slice(0, -1)}${state.endsWith('a') ? 'b' : 'a'}`
      expect(await run(completeCalendarLinkE('user_1', 'code', tampered))).toEqual({
        status: 'error',
        reason: 'invalid_state',
      })
      expect(exchangeCode).not.toHaveBeenCalled()
    })

    it('returns auth_failed when code exchange fails', async () => {
      exchangeCode.mockImplementationOnce(() => Effect.fail(new GoogleAuthError({ message: 'bad code' })))
      const state = signOAuthState('user_1', 'org_1', 'team_1')
      expect(await run(completeCalendarLinkE('user_1', 'code', state))).toEqual({
        status: 'error',
        reason: 'auth_failed',
      })
      expect(recordedWatches).toEqual([])
    })

    it('returns missing_scope when calendar.readonly is not granted', async () => {
      exchangeCode.mockImplementationOnce(() => Effect.succeed({ refreshToken: 'rt_1', scope: 'email' }))
      const state = signOAuthState('user_1', '', '')
      expect(await run(completeCalendarLinkE('user_1', 'code', state))).toEqual({
        status: 'error',
        reason: 'missing_scope',
      })
      expect(recordedWatches).toEqual([])
    })

    it('returns user_not_found when Convex user is missing', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(null)
      const state = signOAuthState('user_1', 'org_1', 'team_1')
      expect(await run(completeCalendarLinkE('user_1', 'code', state))).toEqual({
        status: 'error',
        reason: 'user_not_found',
      })
    })

    it('returns account_save_failed when Connected Account upsert fails', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      vi.mocked(convexGoogleAccounts.upsert).mockResolvedValueOnce(null as any)
      const state = signOAuthState('user_1', 'org_1', 'team_1')
      expect(await run(completeCalendarLinkE('user_1', 'code', state))).toEqual({
        status: 'error',
        reason: 'account_save_failed',
      })
      expect(recordedWatches).toEqual([])
    })

    it('links the Connected Account when the signed-in user started the link', async () => {
      vi.mocked(convexUsers.getById).mockResolvedValueOnce(convexUser as any)
      const state = signOAuthState('user_1', 'org_1', 'team_1')
      expect(await run(completeCalendarLinkE('user_1', 'code_1', state))).toEqual({ status: 'linked' })
      expect(exchangeCode).toHaveBeenCalledWith('code_1')
      expect(convexGoogleAccounts.upsert).toHaveBeenCalledWith({
        userId: 'user_1',
        accountEmail: 'user@test.com',
        refresh_token: 'rt_1',
        scope: CALENDAR_SCOPE,
        isLegacyOnly: true,
      })
      expect(recordedWatches).toEqual([expect.objectContaining({ id: 'user_1', _id: 'user_1' })])
    })
  })

  describe('createOrUpdateGoogleEventAccountE', () => {
    it('creates account when none exists', async () => {
      vi.mocked(convexGoogleAccounts.findByUserAndEmail).mockResolvedValue(null as any)
      vi.mocked(convexGoogleAccounts.findByAccountEmail).mockResolvedValue([] as any)
      vi.mocked(convexGoogleAccounts.upsert).mockResolvedValue({
        _id: 'new_acc',
      } as any)

      await run(createOrUpdateGoogleEventAccountE('user_1', 'refresh', 'calendar'))

      expect(convexGoogleAccounts.upsert).toHaveBeenCalledWith({
        userId: 'user_1',
        accountEmail: 'user@test.com',
        refresh_token: 'refresh',
        scope: 'calendar',
        isLegacyOnly: true,
      })
    })

    it('updates refresh token when account exists for same user', async () => {
      vi.mocked(convexGoogleAccounts.findByUserAndEmail).mockResolvedValue(existingAccount as any)
      vi.mocked(convexGoogleAccounts.update).mockResolvedValue({
        ok: true,
      } as any)

      await run(createOrUpdateGoogleEventAccountE('user_1', 'new_refresh', 'new_scope'))

      expect(convexGoogleAccounts.update).toHaveBeenCalledWith({
        id: existingAccount._id,
        refresh_token: 'new_refresh',
        scope: 'new_scope',
        isLegacyOnly: true,
      })
      expect(convexGoogleCalendars.listByGoogleAccountId).not.toHaveBeenCalled()
    })

    it('rewrites calendar ownership when userId changes', async () => {
      const staleOwnerAccount = {
        ...existingAccount,
        userId: 'user_old',
      }
      vi.mocked(convexGoogleAccounts.findByUserAndEmail).mockResolvedValue(staleOwnerAccount as any)
      vi.mocked(convexGoogleAccounts.update).mockResolvedValue({
        ok: true,
      } as any)
      vi.mocked(convexGoogleCalendars.listByGoogleAccountId).mockResolvedValue([
        {
          _id: 'cal_1',
          userId: 'user_old',
          googleAccountId: staleOwnerAccount._id,
        },
      ] as any)
      vi.mocked(convexGoogleCalendars.update).mockResolvedValue({
        ok: true,
      } as any)

      await run(createOrUpdateGoogleEventAccountE('user_new', 'tok', 'calendar', 'user_old'))

      expect(convexGoogleAccounts.update).toHaveBeenCalledWith({
        id: staleOwnerAccount._id,
        userId: 'user_new',
        refresh_token: 'tok',
        scope: 'calendar',
        isLegacyOnly: true,
      })
      expect(convexGoogleCalendars.update).toHaveBeenCalledWith({
        id: 'cal_1',
        userId: 'user_new',
      })
    })

    it('fails when email exists under different user', async () => {
      vi.mocked(convexGoogleAccounts.findByUserAndEmail).mockResolvedValue(null as any)
      vi.mocked(convexGoogleAccounts.findByAccountEmail).mockResolvedValue([
        { userId: 'other_user', accountEmail: 'user@test.com' },
      ] as any)

      await expect(run(createOrUpdateGoogleEventAccountE('user_1', 'refresh', 'calendar'))).rejects.toMatchObject({
        message: expect.stringContaining('already exists under userId(s) [other_user]'),
      })
    })

    it('returns ConvexLookupError when mutation fails', async () => {
      vi.mocked(convexGoogleAccounts.findByUserAndEmail).mockResolvedValue(null as any)
      vi.mocked(convexGoogleAccounts.findByAccountEmail).mockResolvedValue([] as any)
      vi.mocked(convexGoogleAccounts.upsert).mockResolvedValue(null as any)

      await expect(run(createOrUpdateGoogleEventAccountE('user_1', 'r', 's'))).rejects.toMatchObject({
        message: 'Google account creation failed – Convex mutation returned null',
      })
    })
  })
})
