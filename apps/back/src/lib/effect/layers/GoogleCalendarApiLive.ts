import { Effect, Layer } from 'effect'
import axios from 'axios'
import { get, toInteger } from 'lodash'
import { GoogleCalendarApi } from '../services/GoogleCalendarApi'
import { GoogleApiError, GoogleGoneError, GoogleNotFoundError, GoogleRateLimitError } from '../errors'

const BASE = 'https://www.googleapis.com/calendar/v3'

const authHeaders = (accessToken: string) => ({
  Authorization: `Bearer ${accessToken}`,
  'Content-Type': 'application/json',
})

const toGoogleApiError = (err: unknown, calendarId?: string): GoogleApiError =>
  new GoogleApiError({
    status: get(err, 'response.status', 0) as number,
    message: get(err, 'response.data.error.message', get(err, 'message', 'Unknown Google API error')) as string,
    calendarId,
  })

const mapGetEventsError = (
  err: unknown,
  calendarId: string,
): GoogleApiError | GoogleGoneError | GoogleRateLimitError => {
  const status = get(err, 'response.status', 0) as number
  if (status === 410) return new GoogleGoneError({ calendarId, syncToken: undefined })
  if (status === 429) {
    const retryAfter = toInteger(get(err, 'response.headers.retry-after')) || undefined
    return new GoogleRateLimitError({ retryAfter, calendarId })
  }
  return toGoogleApiError(err, calendarId)
}

const mapGetEventByIdError = (
  err: unknown,
  calendarId: string,
  eventId: string,
): GoogleApiError | GoogleNotFoundError | GoogleGoneError => {
  const status = get(err, 'response.status', 0) as number
  if (status === 404) return new GoogleNotFoundError({ resourceId: eventId, calendarId })
  if (status === 410) return new GoogleGoneError({ calendarId, syncToken: undefined })
  return toGoogleApiError(err, calendarId)
}

const mapWatchError = (err: unknown, calendarId: string): GoogleApiError | GoogleRateLimitError => {
  const status = get(err, 'response.status', 0) as number
  if (status === 429) {
    const retryAfter = toInteger(get(err, 'response.headers.retry-after')) || undefined
    return new GoogleRateLimitError({ retryAfter, calendarId })
  }
  return toGoogleApiError(err, calendarId)
}

export const GoogleCalendarApiLive = Layer.succeed(GoogleCalendarApi, {
  getEvents: ({ accessToken, calendarId, syncToken, pageToken, maxResults = 250 }) =>
    Effect.tryPromise({
      try: async () => {
        let url = `${BASE}/calendars/${encodeURIComponent(calendarId)}/events?maxResults=${maxResults}`
        if (syncToken) url += `&syncToken=${encodeURIComponent(syncToken)}`
        if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`
        const res = await axios.get(url, { headers: authHeaders(accessToken) })
        return {
          events: get(res, 'data.items', []),
          nextSyncToken: get(res, 'data.nextSyncToken') as string | undefined,
          nextPageToken: get(res, 'data.nextPageToken') as string | undefined,
        }
      },
      catch: (err) => mapGetEventsError(err, calendarId),
    }),

  getEventById: ({ accessToken, calendarId, eventId }) =>
    Effect.tryPromise({
      try: async () => {
        const url = `${BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`
        const res = await axios.get(url, { headers: authHeaders(accessToken) })
        return get(res, 'data', null)
      },
      catch: (err) => mapGetEventByIdError(err, calendarId, eventId),
    }),

  watchCalendar: ({ accessToken, calendarId, channelId, webhookUrl }) =>
    Effect.tryPromise({
      try: async () => {
        const url = `${BASE}/calendars/${encodeURIComponent(calendarId)}/events/watch`
        const res = await axios.post(
          url,
          { id: channelId, type: 'web_hook', address: webhookUrl },
          { headers: authHeaders(accessToken) },
        )
        return {
          resourceId: get(res, 'data.resourceId') as string | undefined,
          expiration: get(res, 'data.expiration') as string | undefined,
        }
      },
      catch: (err) => mapWatchError(err, calendarId),
    }).pipe(
      Effect.filterOrFail(
        (data): data is { resourceId: string; expiration: string } => !!data.resourceId && !!data.expiration,
        () =>
          new GoogleApiError({
            status: 502,
            message: 'Missing resourceId or expiration in Google watch response',
            calendarId,
          }),
      ),
    ),

  stopChannel: ({ accessToken, channelId, resourceId }) =>
    Effect.tryPromise({
      try: async () => {
        await axios.post(
          'https://www.googleapis.com/calendar/v3/channels/stop',
          { id: channelId, resourceId },
          { headers: authHeaders(accessToken) },
        )
      },
      catch: (err) => toGoogleApiError(err),
    }),

  listCalendars: ({ accessToken }) =>
    Effect.tryPromise({
      try: async () => {
        const res = await axios.get('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
          headers: authHeaders(accessToken),
        })
        return get(res, 'data.items', [])
      },
      catch: (err) => toGoogleApiError(err),
    }),

  getInstances: ({ accessToken, calendarId, eventId, timeMin, timeMax, maxResults = 250 }) =>
    Effect.tryPromise({
      try: async () => {
        let url = `${BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}/instances`
        url += `?timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&maxResults=${maxResults}`
        const res = await axios.get(url, { headers: authHeaders(accessToken) })
        return get(res, 'data.items', [])
      },
      catch: (err) => toGoogleApiError(err, calendarId),
    }),
})
