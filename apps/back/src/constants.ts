export const __port__ = process.env.PORT
// Clerk
export const __clerk_publishable_key__ = process.env.CLERK_PUBLISHABLE_KEY
export const __clerk_secret_key__ = process.env.CLERK_SECRET_KEY
export const __google_client_id__ = process.env.GOOGLE_CLIENT_ID
export const __google_client_secret__ = process.env.GOOGLE_CLIENT_SECRET
export const __google_redirect_url__ = process.env.GOOGLE_REDIRECT_URL
export const __app_url__ = process.env.APP_URL
export const __api_url__ = process.env.API_URL
// QStash
export const __qstash_callback_url__ = process.env.GOOGLE_REDIRECT_URL

// PostHog (EU ingest; do not use p.karine.invalid)
export const __posthog_api_key__ = process.env.POSTHOG_API_KEY
export const __posthog_host__ = process.env.POSTHOG_HOST || 'https://eu.i.posthog.com'

// Convex
export const __convex_url__ = process.env.CONVEX_URL

// Excluded Google Calendars (calendars that should not be synced)
export const EXCLUDED_GOOGLE_CALENDARS = ['e_2_en#weeknum@group.v.calendar.google.com']
