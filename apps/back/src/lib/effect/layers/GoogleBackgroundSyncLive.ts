import { Cause, Effect, Layer } from 'effect'
import logger from '../../../modules/logger'
import type { ConvexGoogleAccount, ConvexGoogleCalendar } from '../../../modules/convex'
import { GoogleBackgroundSync } from '../services/GoogleBackgroundSync'
import type { SyncUser } from '../pipelines/google-sync-events'
import { watchGoogleCalendarE } from '../pipelines/google-events-webhooks'
import { syncEventsWithGoogleEventE } from '../pipelines/google-sync-events'

const forkBackground = <A, E, R>(
  work: Effect.Effect<A, E, R>,
  onFailure: (cause: Cause.Cause<E>) => void,
): Effect.Effect<void> =>
  Effect.forkDetach(work.pipe(Effect.catchCause((cause) => Effect.sync(() => onFailure(cause))))).pipe(
    Effect.asVoid,
  ) as Effect.Effect<void>

export const GoogleBackgroundSyncLive = Layer.succeed(GoogleBackgroundSync, {
  requestWatch: (user: SyncUser) =>
    forkBackground(watchGoogleCalendarE(user, false), (cause) => {
      logger.error('Background watchGoogleCalendar failed after OAuth link', {
        userId: user.id,
        error: Cause.squash(cause),
      })
    }),
  requestEventSync: (
    user: SyncUser,
    googleAccount: ConvexGoogleAccount,
    googleCalendar: ConvexGoogleCalendar,
    syncToken: string,
  ) =>
    forkBackground(syncEventsWithGoogleEventE(user, googleAccount, googleCalendar, syncToken), (cause) => {
      logger.warn('syncEventsWithGoogleEvent failed after re-enabling calendar sync', {
        userId: user.id,
        calendarId: googleCalendar._id,
        error: Cause.squash(cause),
      })
    }),
})
