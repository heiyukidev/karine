import { Context, Effect } from 'effect'
import type { ConvexGoogleAccount, ConvexGoogleCalendar } from '../../../modules/convex'
import type { SyncUser } from '../pipelines/google-sync-events'

export class GoogleBackgroundSync extends Context.Service<
  GoogleBackgroundSync,
  {
    requestWatch(user: SyncUser): Effect.Effect<void>
    requestEventSync(
      user: SyncUser,
      googleAccount: ConvexGoogleAccount,
      googleCalendar: ConvexGoogleCalendar,
      syncToken: string,
    ): Effect.Effect<void>
  }
>()('GoogleBackgroundSync') {}
