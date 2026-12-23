export const GOOGLE_CALENDAR_ALLOWED_SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
] as const

export const GOOGLE_CALENDAR_REQUIRED_SCOPES = ['https://www.googleapis.com/auth/calendar.readonly'] as const
