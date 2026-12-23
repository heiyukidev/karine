export type Integration = Calendar

export type Calendar = GoogleCalendar

export interface GoogleLinkedCalendar {
  _id?: string
  googleAccountId?: string
  userId?: string
  calendarName?: string
  calendarId?: string
  syncToken?: string
  webhookResourceId?: string
  webhookChannelId?: string
  webhookExpiration?: string
  isWebhookSupported?: boolean
  isSyncActive?: boolean
  targetTeamId?: string
  [key: string]: unknown
}

export interface GoogleCalendarSyncUpdateResponse extends GoogleLinkedCalendar {
  migratedFutureRecurringTasks?: number
}

export interface GoogleCalendar {
  _id?: string
  userId?: string
  accountEmail?: string
  scope?: string
  isLegacyOnly?: boolean
  legacyReminderLastSentAt?: number
  email: string
  grantedScopes: string[]
  missingRequiredScopes: string[]
  isProperlyConnected: boolean
  calendars: GoogleLinkedCalendar[]
  [key: string]: unknown
}
