import { Effect, ManagedRuntime } from 'effect'
import logger from './logger'
import { QStashService } from '../lib/effect/services/QStashService'
import { QStashServiceLive } from '../lib/effect/layers/QStashServiceLive'
import { QStashPublishError } from '../lib/effect/errors'

const qstashRuntime = ManagedRuntime.make(QStashServiceLive)

const runWithQStashLive = <A>(effect: Effect.Effect<A, QStashPublishError, QStashService>) =>
  qstashRuntime.runPromise(effect)

export const publishSyncEvent = (eventId: string, calendarId: string, userId: string, googleCalendarId?: string) => {
  logger.debug('publish sync event', {
    eventId,
    calendarId,
    userId,
    googleCalendarId,
  })
  return runWithQStashLive(
    Effect.gen(function* () {
      const svc = yield* QStashService
      yield* svc.publishSyncEvent({
        eventId,
        calendarId,
        userId,
        googleCalendarId,
      })
    }),
  ).catch((err) => {
    logger.error('publish sync event failed', { err })
  })
}

export const publishSyncWithNextToken = (
  webhookResourceId: string,
  userId: string,
  nextSyncToken: string,
  nextPageToken?: string,
) => {
  logger.debug('publish sync with next token', {
    webhookResourceId,
    userId,
    nextSyncToken,
    nextPageToken,
  })
  return runWithQStashLive(
    Effect.gen(function* () {
      const svc = yield* QStashService
      yield* svc.publishSyncWithNextToken({
        webhookResourceId,
        userId,
        nextSyncToken,
        nextPageToken,
      })
    }),
  ).catch((err) => {
    logger.error('publish sync with next token failed', { err })
  })
}
