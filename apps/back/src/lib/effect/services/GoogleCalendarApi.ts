import { Context, Effect } from 'effect'
import { type GoogleEvent } from '../../../modules/google-sync-domain'
import { GoogleCalendarType } from '../../../entities/Calendar/GoogleAccount/GoogleCalendarType'
import { GoogleApiError, GoogleGoneError, GoogleNotFoundError, GoogleRateLimitError } from '../errors'

export class GoogleCalendarApi extends Context.Service<
  GoogleCalendarApi,
  {
    getEvents(params: {
      accessToken: string
      calendarId: string
      syncToken?: string
      pageToken?: string
      maxResults?: number
    }): Effect.Effect<
      {
        events: GoogleEvent[]
        nextSyncToken?: string
        nextPageToken?: string
      },
      GoogleApiError | GoogleGoneError | GoogleRateLimitError
    >

    getEventById(params: {
      accessToken: string
      calendarId: string
      eventId: string
    }): Effect.Effect<GoogleEvent | null, GoogleApiError | GoogleNotFoundError | GoogleGoneError>

    watchCalendar(params: {
      accessToken: string
      calendarId: string
      channelId: string
      webhookUrl: string
    }): Effect.Effect<{ resourceId: string; expiration: string }, GoogleApiError | GoogleRateLimitError>

    stopChannel(params: {
      accessToken: string
      channelId: string
      resourceId: string
    }): Effect.Effect<void, GoogleApiError>

    listCalendars(params: { accessToken: string }): Effect.Effect<GoogleCalendarType[], GoogleApiError>

    getInstances(params: {
      accessToken: string
      calendarId: string
      eventId: string
      timeMin: string
      timeMax: string
      maxResults?: number
    }): Effect.Effect<GoogleEvent[], GoogleApiError>
  }
>()('GoogleCalendarApi') {}
