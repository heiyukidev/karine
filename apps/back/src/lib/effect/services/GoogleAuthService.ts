import { Context, Effect } from 'effect'
import { GoogleAuthError } from '../errors'

export class GoogleAuthService extends Context.Service<
  GoogleAuthService,
  {
    getAccessToken(refreshToken: string): Effect.Effect<string, GoogleAuthError>

    exchangeCode(code: string): Effect.Effect<{ refreshToken: string; scope: string }, GoogleAuthError>

    getUserInfo(refreshToken: string): Effect.Effect<{ email: string; [key: string]: unknown }, GoogleAuthError>
  }
>()('GoogleAuthService') {}
