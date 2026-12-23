import { Context, Effect } from 'effect'
import { QStashPublishError, WebhookError } from '../errors'

export class QStashService extends Context.Service<
  QStashService,
  {
    publishSyncEvent(params: {
      eventId: string
      calendarId: string
      userId: string
      googleCalendarId?: string
    }): Effect.Effect<void, QStashPublishError>

    publishSyncWithNextToken(params: {
      webhookResourceId: string
      userId: string
      nextSyncToken: string
      nextPageToken?: string
    }): Effect.Effect<void, QStashPublishError>

    verifySignature(params: { signature: string; body: string }): Effect.Effect<void, WebhookError>
  }
>()('QStashService') {}
