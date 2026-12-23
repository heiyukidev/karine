import { CronJob } from 'cron'
import { Cause, Effect } from 'effect'
import { get, map, uniq } from 'lodash'
import { ConvexLookupError } from './lib/effect/errors'
import { MainLive } from './lib/effect/layers'
import { watchGoogleCalendarE } from './lib/effect/pipelines/google-events-webhooks'
import type { SyncUser } from './lib/effect/pipelines/google-sync-events'
import { convexUsers, convexGoogleCalendars } from './modules/convex'
import logger from './modules/logger'

const googleCalendarWatchCronPipelineE = Effect.gen(function* () {
  const allCalendars = yield* Effect.tryPromise({
    try: () => convexGoogleCalendars.listAll(),
    catch: (err) =>
      new ConvexLookupError({
        operation: 'googleCalendars.listAll',
        message: String(get(err, 'message', err)),
      }),
  })

  const userIds = uniq(map(allCalendars ?? [], 'userId'))

  yield* Effect.forEach(
    userIds,
    (userId) =>
      Effect.gen(function* () {
        const convexUser = yield* Effect.tryPromise({
          try: () => convexUsers.getById(userId),
          catch: (err) =>
            new ConvexLookupError({
              operation: 'users.getById',
              entityId: userId,
              message: String(get(err, 'message', err)),
            }),
        })

        if (!convexUser) return

        const syncUser: SyncUser = {
          _id: convexUser._id,
          id: convexUser._id,
          clerkId: convexUser.clerkId,
          email: convexUser.email,
        }

        yield* watchGoogleCalendarE(syncUser)
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.sync(() =>
            logger.error('Cron job error for Google calendar watching (per user)', {
              userId,
              error: Cause.squash(cause),
            }),
          ),
        ),
      ),
    { concurrency: 5 },
  )
})

export default function initCron() {
  if (process.env.NODE_ENV !== 'production') {
    logger.error('Cron jobs are disabled in non-production environment')
    return
  }
  new CronJob(
    '0 0 * * *',
    async function () {
      try {
        await Effect.runPromise(Effect.provide(googleCalendarWatchCronPipelineE, MainLive))
      } catch (error) {
        logger.error('Cron job error for Google calendar watching', { error })
      }
    },
    null,
    true,
    'Europe/Paris',
  )
}
