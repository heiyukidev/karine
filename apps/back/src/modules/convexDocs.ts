import type { Task } from '@karine/types'
import type { RecurrenceConfig, TrackingInterval } from '@karine/types/series'

interface GoogleEventData {
  eventId: string
  calendarId: string
  calendarName?: string
  syncAt?: number
  originalDueDate?: number
  originalRecurrency?: string[]
  originalSummary?: string
  isTheOriginalTask?: boolean
  recurringEventId?: string
  originalStartTimeUnix?: number
  seriesId?: string
  instanceStartTimeUnix?: number
  sourceEventId?: string
  googleAccountId?: string
  googleCalendarId?: string
}

/** Convex `users` document. `_id`-based; not the domain Task vocabulary. */
export interface ConvexUser {
  _id: string
  _creationTime?: number
  clerkId: string
  firstName: string
  lastName: string
  email: string
  isActive: boolean
  isBlocked: boolean
  isEmailValid: boolean
  isAgreeingToTermsOfService: boolean
  subscriptionEndAt?: number
  pictureUrl?: string
  expoNotificationTokens?: string[]
}

/** Convex `orgs` document. */
export interface ConvexOrg {
  _id: string
  _creationTime?: number
  name: string
  pictureUrl?: string
  ownerIds: string[]
  isActive: boolean
}

/** Convex `teams` document. */
export interface ConvexTeam {
  _id: string
  _creationTime?: number
  name: string
  pictureUrl?: string
  orgId: string
  memberIds: string[]
  ownerIds: string[]
  isActive: boolean
  isDeletable: boolean
}

/**
 * Convex `tags` document. `status` is a raw Convex string, not domain `TagStatus`.
 * Domain `Tag` uses `id` + closed `TagStatus` — map at a domain seam, not here.
 */
export interface ConvexTag {
  _id: string
  _creationTime?: number
  title: string
  color: string
  status: string
  ownerId: string
  teamId: string
}

/** Convex `dashboards` document. */
export interface ConvexDashboard {
  _id: string
  _creationTime?: number
  name: string
  userId: string
  orgId: string
  teamIds: string[]
  isActive: boolean
}

/** Convex `apiKeys` document. */
export interface ConvexApiKey {
  _id: string
  _creationTime?: number
  userId: string
  keyHash: string
  keyPrefix: string
  name: string
  teamIds: string[]
  isActive: boolean
}

/** Convex `googleAccounts` document. */
export interface ConvexGoogleAccount {
  _id: string
  _creationTime?: number
  userId: string
  accountEmail: string
  refresh_token: string
  scope: string
  isLegacyOnly: boolean
  legacyReminderLastSentAt?: number
}

/** Convex `googleCalendars` document. */
export interface ConvexGoogleCalendar {
  _id: string
  _creationTime?: number
  googleAccountId: string
  userId: string
  calendarName: string
  calendarId: string
  targetTeamId?: string
  syncToken?: string
  webhookResourceId?: string
  webhookChannelId?: string
  webhookExpiration?: string
  isWebhookSupported?: boolean
  isSyncActive?: boolean
}

/** Persistence adapter: Convex identity plus raw status/priority strings on domain Task fields. */
export type ConvexTask = Omit<
  Task,
  'id' | 'createdAt' | 'status' | 'priority' | 'tracking' | 'externalSource' | 'recurrence'
> & {
  _id: string
  _creationTime?: number
  status: string
  priority: string
  tracking?: { trackingIntervals: TrackingInterval[] }
  recurrence?: RecurrenceConfig
  googleEvent?: GoogleEventData
}
