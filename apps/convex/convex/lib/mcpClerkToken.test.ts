import { beforeEach, describe, expect, it, vi } from 'vitest'
import { jwtVerify } from 'jose'
import { OAUTH_ACCESS_TOKEN_TYP, verifyClerkOAuthAccessToken } from './mcpClerkToken'

vi.mock('jose', () => ({
  createRemoteJWKSet: vi.fn(() => ({})),
  jwtVerify: vi.fn(),
}))

const ISSUER = 'https://clerk.example.com'

describe('verifyClerkOAuthAccessToken', () => {
  beforeEach(() => {
    vi.mocked(jwtVerify).mockReset()
  })

  it('maps a Clerk OAuth subject to clerkUserId', async () => {
    vi.mocked(jwtVerify).mockResolvedValue({
      payload: { sub: 'user_abc', iss: ISSUER },
    } as never)

    await expect(verifyClerkOAuthAccessToken('oauth-token', ISSUER)).resolves.toEqual({
      clerkUserId: 'user_abc',
    })
  })

  it('only accepts OAuth access tokens, not session or JWT-template tokens', async () => {
    vi.mocked(jwtVerify).mockResolvedValue({ payload: { sub: 'user_abc', iss: ISSUER } } as never)

    await verifyClerkOAuthAccessToken('oauth-token', ISSUER)

    expect(OAUTH_ACCESS_TOKEN_TYP).toBe('at+jwt')
    expect(jwtVerify).toHaveBeenCalledWith('oauth-token', expect.anything(), { issuer: ISSUER, typ: 'at+jwt' })
  })

  it('rejects Convex session JWTs with aud convex', async () => {
    vi.mocked(jwtVerify).mockResolvedValue({
      payload: { sub: 'user_abc', aud: 'convex', iss: ISSUER },
    } as never)

    await expect(verifyClerkOAuthAccessToken('session-jwt', ISSUER)).resolves.toBeNull()
  })

  it('rejects Convex session JWTs when aud is the single-entry array convex', async () => {
    vi.mocked(jwtVerify).mockResolvedValue({
      payload: { sub: 'user_abc', aud: ['convex'], iss: ISSUER },
    } as never)

    await expect(verifyClerkOAuthAccessToken('session-jwt', ISSUER)).resolves.toBeNull()
  })

  it('returns null when sub is missing', async () => {
    vi.mocked(jwtVerify).mockResolvedValue({
      payload: { iss: ISSUER },
    } as never)

    await expect(verifyClerkOAuthAccessToken('oauth-token', ISSUER)).resolves.toBeNull()
  })

  it('returns null when verification fails', async () => {
    vi.mocked(jwtVerify).mockRejectedValue(new Error('expired'))

    await expect(verifyClerkOAuthAccessToken('expired-token', ISSUER)).resolves.toBeNull()
  })

  it('returns null when token or issuer is empty', async () => {
    await expect(verifyClerkOAuthAccessToken('', ISSUER)).resolves.toBeNull()
    await expect(verifyClerkOAuthAccessToken('oauth-token', '')).resolves.toBeNull()
    expect(jwtVerify).not.toHaveBeenCalled()
  })
})
