import { Effect, Layer } from 'effect'
import { ConvexHttpClient } from 'convex/browser'
import { get } from 'lodash'
import { ConvexService } from '../services/ConvexService'
import { ConvexLookupError } from '../errors'

const failedService = {
  query: <T>(operation: string, _fnRef: any, _args: Record<string, unknown>) =>
    Effect.fail(
      new ConvexLookupError({
        operation,
        entityId: undefined,
        message: 'Convex client not initialized (missing env vars)',
      }),
    ) as Effect.Effect<T, ConvexLookupError>,
  mutation: <T>(operation: string, _fnRef: any, _args: Record<string, unknown>) =>
    Effect.fail(
      new ConvexLookupError({
        operation,
        entityId: undefined,
        message: 'Convex client not initialized (missing env vars)',
      }),
    ) as Effect.Effect<T, ConvexLookupError>,
}

export const ConvexServiceLive = Layer.effect(
  ConvexService,
  Effect.sync(() => {
    const convexUrl = process.env.CONVEX_URL
    const deployKey = process.env.CONVEX_DEPLOY_KEY

    if (!convexUrl || !deployKey) return failedService

    const client = new ConvexHttpClient(convexUrl)
    if (typeof (client as any).setAdminAuth === 'function') {
      ;(client as any).setAdminAuth(deployKey)
    }

    return {
      query: <T>(operation: string, fnRef: any, args: Record<string, unknown>) =>
        Effect.tryPromise({
          try: () => client.query(fnRef, args) as Promise<T>,
          catch: (err) =>
            new ConvexLookupError({
              operation,
              entityId: get(args, 'id', get(args, 'taskId')) as string | undefined,
              message: String(get(err, 'message', err)),
            }),
        }),

      mutation: <T>(operation: string, fnRef: any, args: Record<string, unknown>) =>
        Effect.tryPromise({
          try: () => client.mutation(fnRef, args) as Promise<T>,
          catch: (err) =>
            new ConvexLookupError({
              operation,
              entityId: get(args, 'id', get(args, 'taskId')) as string | undefined,
              message: String(get(err, 'message', err)),
            }),
        }),
    }
  }),
)
