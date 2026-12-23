import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'

const crons = cronJobs()

crons.interval('send due reminders', { minutes: 1 }, internal.notifications.sendDueReminders)

crons.interval(
  'purge stale catch up attention rows',
  { hours: 24 },
  internal.catchUp.purgeExpiredCatchUpAttentionRecords,
)

crons.interval(
  'sweep orphaned attachment storage',
  { hours: 24 },
  internal.migrations.sweepOrphanedAttachmentStorage.kickoff,
  { dryRun: false },
)

crons.interval('purge Activity older than 90 days', { hours: 24 }, internal.activityRetention.purgeExpired)

export default crons
