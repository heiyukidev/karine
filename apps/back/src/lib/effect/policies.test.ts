import { describe, it, expect } from 'vitest'
import { Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { ConvexLookupError, GoogleApiError, GoogleRateLimitError, WebhookError } from './errors'
import { withConvexRetry, withGoogleRetry, withWebhookRetry } from './policies'

const provideTest = <A, E>(self: Effect.Effect<A, E, never>) => self.pipe(Effect.provide(TestClock.layer()))

const forkAdvanceJoin = <A, E>(
  program: Effect.Effect<A, E, never>,
  ...durations: Array<Parameters<typeof TestClock.adjust>[0]>
) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(program)
    yield* Effect.forEach(durations, (d) => TestClock.adjust(d))
    return yield* Fiber.join(fiber)
  }).pipe(Effect.provide(TestClock.layer()))

describe('withGoogleRetry', () => {
  it('retries on GoogleRateLimitError until success after two failures (3 total attempts)', async () => {
    let attempts = 0
    const inner = Effect.suspend(() => {
      attempts++
      if (attempts < 3) {
        return Effect.fail(new GoogleRateLimitError({}))
      }
      return Effect.succeed('ok' as const)
    })
    const result = await Effect.runPromise(forkAdvanceJoin(withGoogleRetry(inner), '1 second', '2 seconds'))
    expect(result).toBe('ok')
    expect(attempts).toBe(3)
  })

  it('does not retry on GoogleApiError', async () => {
    let attempts = 0
    const inner = Effect.suspend(() => {
      attempts++
      return Effect.fail(
        new GoogleApiError({
          status: 500,
          message: 'err',
        }),
      )
    })
    await expect(Effect.runPromise(provideTest(withGoogleRetry(inner)))).rejects.toBeDefined()
    expect(attempts).toBe(1)
  })

  it('stops after 3 attempts when error is always GoogleRateLimitError', async () => {
    let attempts = 0
    const inner = Effect.suspend(() => {
      attempts++
      return Effect.fail(new GoogleRateLimitError({}))
    })
    await expect(
      Effect.runPromise(forkAdvanceJoin(withGoogleRetry(inner), '1 second', '2 seconds')),
    ).rejects.toBeDefined()
    expect(attempts).toBe(3)
  })
})

describe('withConvexRetry', () => {
  it('retries on ConvexLookupError once (2 total attempts)', async () => {
    let attempts = 0
    const inner = Effect.suspend(() => {
      attempts++
      if (attempts < 2) {
        return Effect.fail(new ConvexLookupError({ operation: 'get' }))
      }
      return Effect.succeed('ok' as const)
    })
    const result = await Effect.runPromise(forkAdvanceJoin(withConvexRetry(inner), '500 millis'))
    expect(result).toBe('ok')
    expect(attempts).toBe(2)
  })

  it('does not retry on other errors', async () => {
    let attempts = 0
    const inner = Effect.suspend(() => {
      attempts++
      return Effect.fail(new GoogleApiError({ status: 500, message: 'x' }))
    })
    await expect(Effect.runPromise(provideTest(withConvexRetry(inner)))).rejects.toBeDefined()
    expect(attempts).toBe(1)
  })
})

describe('withWebhookRetry', () => {
  it('retries on WebhookError until success after two failures (3 total attempts)', async () => {
    let attempts = 0
    const inner = Effect.suspend(() => {
      attempts++
      if (attempts < 3) {
        return Effect.fail(new WebhookError({ reason: 'bad' }))
      }
      return Effect.succeed('ok' as const)
    })
    const result = await Effect.runPromise(forkAdvanceJoin(withWebhookRetry(inner), '2 seconds', '4 seconds'))
    expect(result).toBe('ok')
    expect(attempts).toBe(3)
  })

  it('does not retry on other errors', async () => {
    let attempts = 0
    const inner = Effect.suspend(() => {
      attempts++
      return Effect.fail(new GoogleApiError({ status: 400, message: 'x' }))
    })
    await expect(Effect.runPromise(provideTest(withWebhookRetry(inner)))).rejects.toBeDefined()
    expect(attempts).toBe(1)
  })
})
