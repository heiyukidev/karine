import { Schedule, Effect } from 'effect'

export const googleRetrySchedule = Schedule.max([Schedule.exponential('1 second'), Schedule.recurs(2)])

export const convexRetrySchedule = Schedule.max([Schedule.fixed('500 millis'), Schedule.recurs(1)])

export const webhookRetrySchedule = Schedule.max([Schedule.exponential('2 seconds'), Schedule.recurs(2)])

export const withGoogleRetry = <A, E extends { _tag: string }, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  effect.pipe(
    Effect.retry({
      schedule: googleRetrySchedule,
      while: (e) => e._tag === 'GoogleRateLimitError',
    }),
  )

export const withConvexRetry = <A, E extends { _tag: string }, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  effect.pipe(
    Effect.retry({
      schedule: convexRetrySchedule,
      while: (e) => e._tag === 'ConvexLookupError',
    }),
  )

export const withWebhookRetry = <A, E extends { _tag: string }, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  effect.pipe(
    Effect.retry({
      schedule: webhookRetrySchedule,
      while: (e) => e._tag === 'WebhookError',
    }),
  )
