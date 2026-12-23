export interface GoogleCalendarType {
  kind: string
  etag: string
  id: string
  summary: string
  timeZone: string
  colorId: string
  backgroundColor: string
  foregroundColor: string
  selected?: boolean
  accessRole: string
  defaultReminders: DefaultReminder[]
  notificationSettings: NotificationSettings
  primary?: boolean
  conferenceProperties: ConferenceProperties
}

export interface ConferenceProperties {
  allowedConferenceSolutionTypes: string[]
}

export interface DefaultReminder {
  method: string
  minutes: number
}

export interface NotificationSettings {
  notifications: Notification[]
}

export interface Notification {
  type: string
  method: string
}
