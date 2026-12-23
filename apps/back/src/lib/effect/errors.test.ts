import { describe, it, expect } from 'vitest'
import { map } from 'lodash'
import { Effect, Result, Equal } from 'effect'
import {
  ClerkApiError,
  ConvexLookupError,
  GoogleApiError,
  GoogleAuthError,
  GoogleGoneError,
  GoogleNotFoundError,
  GoogleRateLimitError,
  QStashPublishError,
  ValidationError,
  WebhookError,
} from './errors'

describe('TaggedError construction', () => {
  it.each([
    ['GoogleApiError', () => new GoogleApiError({ status: 400, message: 'bad', calendarId: 'cal' })],
    ['GoogleAuthError', () => new GoogleAuthError({ message: 'auth', refreshToken: 'rt' })],
    ['GoogleRateLimitError', () => new GoogleRateLimitError({ retryAfter: 5, calendarId: 'cal' })],
    ['GoogleNotFoundError', () => new GoogleNotFoundError({ resourceId: 'r1', calendarId: 'cal' })],
    ['GoogleGoneError', () => new GoogleGoneError({ calendarId: 'cal', syncToken: 't' })],
    [
      'ConvexLookupError',
      () =>
        new ConvexLookupError({
          operation: 'get',
          entityId: 'e1',
          message: 'm',
        }),
    ],
    ['QStashPublishError', () => new QStashPublishError({ queue: 'q', message: 'm' })],
    ['WebhookError', () => new WebhookError({ reason: 'r', calendarId: 'cal' })],
    ['ValidationError', () => new ValidationError({ message: 'v', field: 'f' })],
    ['ClerkApiError', () => new ClerkApiError({ message: 'c', clerkId: 'id' })],
  ] as const)('%s has correct _tag', (tag, factory) => {
    expect(factory()._tag).toBe(tag)
  })
})

describe('TaggedError fields', () => {
  it('GoogleApiError carries declared fields', () => {
    const err = new GoogleApiError({
      status: 503,
      message: 'unavailable',
      calendarId: 'cal-1',
    })
    expect(err.status).toBe(503)
    expect(err.message).toBe('unavailable')
    expect(err.calendarId).toBe('cal-1')
  })

  it('GoogleAuthError carries declared fields', () => {
    const err = new GoogleAuthError({ message: 'expired', refreshToken: 'tok' })
    expect(err.message).toBe('expired')
    expect(err.refreshToken).toBe('tok')
  })

  it('GoogleRateLimitError carries declared fields', () => {
    const err = new GoogleRateLimitError({ retryAfter: 10, calendarId: 'cal' })
    expect(err.retryAfter).toBe(10)
    expect(err.calendarId).toBe('cal')
  })

  it('GoogleNotFoundError carries declared fields', () => {
    const err = new GoogleNotFoundError({
      resourceId: 'evt',
      calendarId: 'cal',
    })
    expect(err.resourceId).toBe('evt')
    expect(err.calendarId).toBe('cal')
  })

  it('GoogleGoneError carries declared fields', () => {
    const err = new GoogleGoneError({ calendarId: 'cal', syncToken: 'st' })
    expect(err.calendarId).toBe('cal')
    expect(err.syncToken).toBe('st')
  })

  it('ConvexLookupError carries declared fields', () => {
    const err = new ConvexLookupError({
      operation: 'patch',
      entityId: 'x',
      message: 'm',
    })
    expect(err.operation).toBe('patch')
    expect(err.entityId).toBe('x')
    expect(err.message).toBe('m')
  })

  it('QStashPublishError carries declared fields', () => {
    const err = new QStashPublishError({ queue: 'jobs', message: 'fail' })
    expect(err.queue).toBe('jobs')
    expect(err.message).toBe('fail')
  })

  it('WebhookError carries declared fields', () => {
    const err = new WebhookError({ reason: 'sig', calendarId: 'c' })
    expect(err.reason).toBe('sig')
    expect(err.calendarId).toBe('c')
  })

  it('ValidationError carries declared fields', () => {
    const err = new ValidationError({ message: 'bad', field: 'email' })
    expect(err.message).toBe('bad')
    expect(err.field).toBe('email')
  })
})

describe('Effect.fail and Effect.catchTag', () => {
  it('Effect.fail preserves GoogleApiError tag', async () => {
    const program = Effect.fail(new GoogleApiError({ status: 404, message: 'missing' }))
    const result = await Effect.runPromise(Effect.result(program))
    expect(Result.isFailure(result)).toBe(true)
    if (Result.isFailure(result)) {
      expect(result.failure._tag).toBe('GoogleApiError')
      expect(result.failure.status).toBe(404)
      expect(result.failure.message).toBe('missing')
    }
  })

  it('catchTag recovers matching errors', async () => {
    const program = Effect.fail(new GoogleApiError({ status: 500, message: 'x' })).pipe(
      Effect.catchTag('GoogleApiError', () => Effect.succeed('recovered' as const)),
    )
    await expect(Effect.runPromise(program)).resolves.toBe('recovered')
  })

  it('catchTag ignores non-matching errors', async () => {
    const program = (
      Effect.fail(new ValidationError({ message: 'x' })) as Effect.Effect<
        never,
        ValidationError | GoogleApiError,
        never
      >
    ).pipe(Effect.catchTag('GoogleApiError', () => Effect.succeed('nope' as const)))
    const result = await Effect.runPromise(Effect.result(program))
    expect(Result.isFailure(result)).toBe(true)
    if (Result.isFailure(result)) {
      expect(result.failure._tag).toBe('ValidationError')
    }
  })
})

describe('structural equality', () => {
  it('two GoogleApiError instances with same fields are equal', () => {
    const a = new GoogleApiError({ status: 400, message: 'm', calendarId: 'c' })
    const b = new GoogleApiError({ status: 400, message: 'm', calendarId: 'c' })
    expect(Equal.equals(a, b)).toBe(true)
  })

  it('differs when a field differs', () => {
    const a = new GoogleRateLimitError({ retryAfter: 1, calendarId: 'c' })
    const b = new GoogleRateLimitError({ retryAfter: 2, calendarId: 'c' })
    expect(Equal.equals(a, b)).toBe(false)
  })
})

describe('optional fields', () => {
  it('omitted optional fields are undefined', () => {
    map(
      [
        () => expect(new GoogleApiError({ status: 200, message: 'ok' }).calendarId).toBeUndefined(),
        () => expect(new GoogleAuthError({ message: 'x' }).refreshToken).toBeUndefined(),
        () => {
          const rate = new GoogleRateLimitError({})
          expect(rate.retryAfter).toBeUndefined()
          expect(rate.calendarId).toBeUndefined()
        },
        () => expect(new GoogleNotFoundError({ resourceId: 'r' }).calendarId).toBeUndefined(),
        () => expect(new GoogleGoneError({ calendarId: 'cal' }).syncToken).toBeUndefined(),
        () => expect(new ConvexLookupError({ operation: 'list' }).entityId).toBeUndefined(),
        () => expect(new WebhookError({ reason: 'x' }).calendarId).toBeUndefined(),
        () => expect(new ValidationError({ message: 'x' }).field).toBeUndefined(),
      ],
      (assert) => assert(),
    )
  })
})
