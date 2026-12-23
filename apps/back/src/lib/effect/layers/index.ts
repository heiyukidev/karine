import { Layer } from 'effect'
import { GoogleCalendarApiLive } from './GoogleCalendarApiLive'
import { GoogleAuthServiceLive } from './GoogleAuthServiceLive'
import { ConvexServiceLive } from './ConvexServiceLive'
import { QStashServiceLive } from './QStashServiceLive'
import { GoogleBackgroundSyncLive } from './GoogleBackgroundSyncLive'

export { GoogleCalendarApiLive } from './GoogleCalendarApiLive'
export { GoogleAuthServiceLive } from './GoogleAuthServiceLive'
export { ConvexServiceLive } from './ConvexServiceLive'
export { QStashServiceLive } from './QStashServiceLive'
export { GoogleBackgroundSyncLive } from './GoogleBackgroundSyncLive'

export const MainLive = Layer.mergeAll(
  GoogleCalendarApiLive,
  GoogleAuthServiceLive,
  ConvexServiceLive,
  QStashServiceLive,
  GoogleBackgroundSyncLive,
)
