import { Effect, Layer } from 'effect'
import { Client, Receiver } from '@upstash/qstash'
import { get } from 'lodash'
import { QStashService } from '../services/QStashService'
import { QStashPublishError, WebhookError } from '../errors'
import { __qstash_callback_url__ } from '../../../constants'
import logger from '../../../modules/logger'

const requireCallbackUrl = (queue: string) =>
  Effect.filterOrFail(
    Effect.succeed(__qstash_callback_url__),
    (url): url is string => !!url,
    () =>
      new QStashPublishError({
        queue,
        message: 'QSTASH_CALLBACK_URL is not configured',
      }),
  )

const makeVerifySignature = () => {
  const currentSigningKey = get(process.env, 'QSTASH_CURRENT_SIGNING_KEY') as string | undefined
  const nextSigningKey = get(process.env, 'QSTASH_NEXT_SIGNING_KEY') as string | undefined
  if (!currentSigningKey || !nextSigningKey) {
    return () => {
      logger.error('QStash signing keys not configured, rejecting request')
      return Effect.fail(
        new WebhookError({
          reason: 'missing_keys',
        }),
      )
    }
  }

  const receiver = new Receiver({
    currentSigningKey,
    nextSigningKey,
  })

  return ({ signature, body }: { signature: string; body: string }) =>
    Effect.tryPromise({
      try: () => receiver.verify({ signature, body }),
      catch: () =>
        new WebhookError({
          reason: 'invalid_signature',
        }),
    }).pipe(
      Effect.filterOrFail(
        (isValid) => isValid === true,
        () =>
          new WebhookError({
            reason: 'invalid_signature',
          }),
      ),
      Effect.asVoid,
    )
}

const failedPublish = {
  publishSyncEvent: () =>
    Effect.fail(
      new QStashPublishError({
        queue: 'sync-event',
        message: 'QSTASH_TOKEN is not configured',
      }),
    ) as Effect.Effect<void, QStashPublishError>,
  publishSyncWithNextToken: () =>
    Effect.fail(
      new QStashPublishError({
        queue: 'sync-multiple-event',
        message: 'QSTASH_TOKEN is not configured',
      }),
    ) as Effect.Effect<void, QStashPublishError>,
}

export const QStashServiceLive = Layer.effect(
  QStashService,
  Effect.sync(() => {
    const verifySignature = makeVerifySignature()
    const token = get(process.env, 'QSTASH_TOKEN') as string | undefined
    if (!token) {
      return { ...failedPublish, verifySignature }
    }

    const qstashClient = new Client({ token })
    const syncEventQueue = qstashClient.queue({ queueName: 'sync-event' })
    const syncMultipleEventQueue = qstashClient.queue({
      queueName: 'sync-multiple-event',
    })

    void Promise.all([
      syncEventQueue.upsert({ parallelism: 1 }),
      syncMultipleEventQueue.upsert({ parallelism: 1 }),
    ]).catch((err) => {
      logger.warn('QStash queue upsert failed', { err })
    })

    return {
      publishSyncEvent: ({
        eventId,
        calendarId,
        userId,
        googleCalendarId,
      }: {
        eventId: string
        calendarId: string
        userId: string
        googleCalendarId?: string
      }) =>
        requireCallbackUrl('sync-event').pipe(
          Effect.flatMap((callbackUrl) =>
            Effect.tryPromise({
              try: () =>
                syncEventQueue.enqueueJSON({
                  url: callbackUrl + '/v1/integrations/calendar/qstash/events/sync',
                  body: {
                    eventId,
                    calendarId,
                    userId,
                    ...(googleCalendarId && { googleCalendarId }),
                  },
                }),
              catch: (err) =>
                new QStashPublishError({
                  queue: 'sync-event',
                  message: String(err),
                }),
            }),
          ),
          Effect.asVoid,
        ),

      publishSyncWithNextToken: ({
        webhookResourceId,
        userId,
        nextSyncToken,
        nextPageToken,
      }: {
        webhookResourceId: string
        userId: string
        nextSyncToken: string
        nextPageToken?: string
      }) =>
        requireCallbackUrl('sync-multiple-event').pipe(
          Effect.flatMap((callbackUrl) =>
            Effect.tryPromise({
              try: () =>
                syncMultipleEventQueue.enqueueJSON({
                  url: callbackUrl + '/v1/integrations/calendar/qstash/events',
                  body: {
                    webhookResourceId,
                    userId,
                    nextSyncToken,
                    nextPageToken,
                  },
                }),
              catch: (err) =>
                new QStashPublishError({
                  queue: 'sync-multiple-event',
                  message: String(err),
                }),
            }),
          ),
          Effect.asVoid,
        ),

      verifySignature,
    }
  }),
)
