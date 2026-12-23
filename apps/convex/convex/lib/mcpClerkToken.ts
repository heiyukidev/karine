import { createRemoteJWKSet, jwtVerify } from 'jose'
import { get, isArray, size, trim } from 'lodash'
import type { McpAccessTokenClaims, McpHttpConfig } from './mcpHttp'

const DEFAULT_PUBLIC_ORIGIN = 'https://actions.karine.invalid'
export const OAUTH_ACCESS_TOKEN_TYP = 'at+jwt'

const publicOrigin = (): string => {
  const raw = trim(process.env.MCP_PUBLIC_ORIGIN ?? process.env.CONVEX_SITE_URL ?? '')
  if (raw !== '') {
    return raw.replace(/\/$/, '')
  }
  return DEFAULT_PUBLIC_ORIGIN
}

const clerkIssuer = (): string => trim(process.env.CLERK_FRONTEND_API_URL ?? '').replace(/\/$/, '')

const jwksForIssuer = (issuer: string) => createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))

export const verifyClerkOAuthAccessToken = async (
  token: string,
  issuer = clerkIssuer(),
): Promise<McpAccessTokenClaims | null> => {
  if (!token || !issuer) return null
  try {
    // `at+jwt` (RFC 9068) is what Clerk stamps on OAuth access tokens; session and JWT-template tokens are `JWT`.
    const { payload } = await jwtVerify(token, jwksForIssuer(issuer), { issuer, typ: OAUTH_ACCESS_TOKEN_TYP })
    const clerkUserId = get(payload, 'sub')
    if (typeof clerkUserId !== 'string' || trim(clerkUserId) === '') return null
    const aud = get(payload, 'aud')
    if (aud === 'convex' || (isArray(aud) && size(aud) === 1 && aud[0] === 'convex')) {
      return null
    }
    // RFC 9068 names the OAuth client in `client_id`; `azp` is the older spelling.
    const clientId = get(payload, 'client_id') ?? get(payload, 'azp')
    return typeof clientId === 'string' && trim(clientId) !== '' ? { clerkUserId, clientId } : { clerkUserId }
  } catch {
    return null
  }
}

export const mcpHttpConfigFromEnv = (): McpHttpConfig => {
  const origin = publicOrigin()
  const authorizationServer = clerkIssuer()
  return {
    resourceUrl: `${origin}/mcp`,
    authorizationServer,
    verifyAccessToken: (token) => verifyClerkOAuthAccessToken(token, authorizationServer),
  }
}
