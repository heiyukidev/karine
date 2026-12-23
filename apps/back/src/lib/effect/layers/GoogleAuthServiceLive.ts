import { Effect, Layer } from 'effect'
import axios from 'axios'
import { get } from 'lodash'
import { GoogleAuthService } from '../services/GoogleAuthService'
import { GoogleAuthError } from '../errors'
import { __google_client_id__, __google_client_secret__, __google_redirect_url__ } from '../../../constants'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const USER_INFO_URL = 'https://www.googleapis.com/oauth2/v1/userinfo'

const toAuthError = (err: unknown): GoogleAuthError =>
  new GoogleAuthError({
    message: get(err, 'response.data.error_description', get(err, 'message', 'Google auth failure')) as string,
  })

const refreshAccessToken = (refreshToken: string) =>
  Effect.tryPromise({
    try: async () => {
      const res = await axios.post(TOKEN_URL, {
        client_id: __google_client_id__,
        client_secret: __google_client_secret__,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      })
      return get(res, 'data.access_token') as string | undefined
    },
    catch: toAuthError,
  }).pipe(
    Effect.filterOrFail(
      (token): token is string => !!token,
      () =>
        new GoogleAuthError({
          message: 'No access_token in Google OAuth response',
        }),
    ),
  )

export const GoogleAuthServiceLive = Layer.succeed(GoogleAuthService, {
  getAccessToken: (refreshToken) => refreshAccessToken(refreshToken),

  exchangeCode: (code) =>
    Effect.tryPromise({
      try: async () => {
        const res = await axios.post(TOKEN_URL, {
          code,
          client_id: __google_client_id__,
          client_secret: __google_client_secret__,
          redirect_uri: `${__google_redirect_url__}/v1/integrations/calendar/callback`,
          grant_type: 'authorization_code',
        })
        return {
          refreshToken: get(res, 'data.refresh_token') as string | undefined,
          scope: get(res, 'data.scope') as string | undefined,
        }
      },
      catch: toAuthError,
    }).pipe(
      Effect.filterOrFail(
        (data): data is { refreshToken: string; scope: string } => !!data.refreshToken && !!data.scope,
        () =>
          new GoogleAuthError({
            message: 'Missing refresh_token or scope in Google OAuth response',
          }),
      ),
    ),

  getUserInfo: (refreshToken) =>
    refreshAccessToken(refreshToken).pipe(
      Effect.flatMap((accessToken) =>
        Effect.tryPromise({
          try: async () => {
            const res = await axios.get(USER_INFO_URL, {
              headers: { Authorization: `Bearer ${accessToken}` },
            })
            return get(res, 'data') as { email: string; [key: string]: unknown } | undefined
          },
          catch: toAuthError,
        }),
      ),
      Effect.filterOrFail(
        (data): data is { email: string; [key: string]: unknown } => !!data && !!data.email,
        () => new GoogleAuthError({ message: 'No user info returned from Google' }),
      ),
    ),
})
