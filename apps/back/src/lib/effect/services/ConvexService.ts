import { Context, Effect } from 'effect'
import { ConvexLookupError } from '../errors'

export class ConvexService extends Context.Service<
  ConvexService,
  {
    query<T>(operation: string, fnRef: any, args: Record<string, unknown>): Effect.Effect<T, ConvexLookupError>

    mutation<T>(operation: string, fnRef: any, args: Record<string, unknown>): Effect.Effect<T, ConvexLookupError>
  }
>()('ConvexService') {}
