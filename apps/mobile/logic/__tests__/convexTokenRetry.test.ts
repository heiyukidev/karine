import { describe, expect, it, vi } from 'vitest'
import {
  createConvexTokenFetches,
  fetchConvexTokenWithRetry,
  signOutAfterConvexSignInFailed,
} from '../convexTokenRetry'

const noSleep = vi.fn(async (_ms: number) => {})

describe('fetchConvexTokenWithRetry', () => {
  it('returns the first token without waiting', async () => {
    const sleep = vi.fn(async (_ms: number) => {})
    await expect(fetchConvexTokenWithRetry(async () => 'jwt', [500, 1000], sleep)).resolves.toBe('jwt')
    expect(sleep).not.toHaveBeenCalled()
  })

  it('retries a throw and a null with backoff until a token comes', async () => {
    const sleep = vi.fn(async (_ms: number) => {})
    const fetchToken = vi
      .fn<() => Promise<string | null>>()
      .mockRejectedValueOnce(new Error('Too many requests'))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('jwt')
    await expect(fetchConvexTokenWithRetry(fetchToken, [500, 1000, 2000, 4000], sleep)).resolves.toBe('jwt')
    expect(fetchToken).toHaveBeenCalledTimes(3)
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([500, 1000])
  })

  it('returns null once every retry has failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetchToken = vi.fn(async (): Promise<string | null> => {
      throw new Error('Too many requests')
    })
    await expect(fetchConvexTokenWithRetry(fetchToken, [500, 1000, 2000, 4000], noSleep)).resolves.toBeNull()
    expect(fetchToken).toHaveBeenCalledTimes(5)
  })
})

/** A sleep that waits until the test lets it go. */
const heldSleep = () => {
  const pending: Array<() => void> = []
  const sleep = (_ms: number) => new Promise<void>((resolve) => pending.push(resolve))
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
  const releaseAll = async () => {
    await settle()
    while (pending.length) pending.shift()!()
    await settle()
  }
  return { sleep, releaseAll }
}

const failingFetch = vi.fn(async (): Promise<string | null> => null)

describe('createConvexTokenFetches', () => {
  it('ignores a stale fetch that gives up after a Retry, and stops it retrying', async () => {
    const failed: boolean[] = []
    const { sleep, releaseAll } = heldSleep()
    const fetches = createConvexTokenFetches((f) => failed.push(f), [500, 1000], sleep)
    const fetchToken = vi.fn(async (): Promise<string | null> => null)

    const stale = fetches.fetch(fetchToken)
    await Promise.resolve()
    fetches.restart()
    await releaseAll()

    await expect(stale).resolves.toBeNull()
    expect(fetchToken).toHaveBeenCalledTimes(1)
    expect(failed.at(-1)).toBe(false)
  })

  it('lets the current fetch report its give-up', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const failed: boolean[] = []
    const fetches = createConvexTokenFetches((f) => failed.push(f), [500], noSleep)
    fetches.restart()
    await expect(fetches.fetch(failingFetch)).resolves.toBeNull()
    expect(failed.at(-1)).toBe(true)
  })

  it('clears the error on sign-out', async () => {
    const failed: boolean[] = []
    const fetches = createConvexTokenFetches((f) => failed.push(f), [500], noSleep)
    await fetches.fetch(failingFetch)
    expect(failed.at(-1)).toBe(true)
    fetches.restart()
    expect(failed.at(-1)).toBe(false)
  })

  it('keeps the error hidden on the next sign-in until its own fetch gives up', async () => {
    const failed: boolean[] = []
    const { sleep, releaseAll } = heldSleep()
    const fetches = createConvexTokenFetches((f) => failed.push(f), [500], sleep)

    const first = fetches.fetch(failingFetch)
    await releaseAll()
    await first
    expect(failed.at(-1)).toBe(true)

    fetches.restart()
    const next = fetches.fetch(failingFetch)
    await Promise.resolve()
    expect(failed.at(-1)).toBe(false)

    await releaseAll()
    await next
    expect(failed.at(-1)).toBe(true)
  })

  it("asks once with no backoff on Convex's forced refetch after a give-up", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const failed: boolean[] = []
    const sleep = vi.fn(async (_ms: number) => {})
    const fetches = createConvexTokenFetches((f) => failed.push(f), [500, 1000], sleep)
    const fetchToken = vi.fn(async (): Promise<string | null> => null)

    await fetches.fetch(fetchToken)
    expect(fetchToken).toHaveBeenCalledTimes(3)
    expect(sleep).toHaveBeenCalledTimes(2)

    await expect(fetches.fetch(fetchToken)).resolves.toBeNull()
    expect(fetchToken).toHaveBeenCalledTimes(4)
    expect(sleep).toHaveBeenCalledTimes(2)
    expect(failed.at(-1)).toBe(true)
  })

  it('backs off again after a Retry or a token', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sleep = vi.fn(async (_ms: number) => {})
    const fetches = createConvexTokenFetches(() => {}, [500], sleep)

    await fetches.fetch(failingFetch)
    fetches.restart()
    await fetches.fetch(failingFetch)
    expect(sleep).toHaveBeenCalledTimes(2)

    await fetches.fetch(async () => 'jwt')
    await fetches.fetch(failingFetch)
    expect(sleep).toHaveBeenCalledTimes(3)
  })
})

describe('signOutAfterConvexSignInFailed', () => {
  it('ends the device session before Clerk signs out, so the screen goes to sign-in', async () => {
    const calls: string[] = []
    await signOutAfterConvexSignInFailed({
      endDeviceSession: () => calls.push('device'),
      clerkSignOut: async () => calls.push('clerk'),
    })
    expect(calls).toEqual(['device', 'clerk'])
  })

  it('settles when Clerk sign-out fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(
      signOutAfterConvexSignInFailed({
        endDeviceSession: () => {},
        clerkSignOut: async () => Promise.reject(new Error('offline')),
      }),
    ).resolves.toBeUndefined()
  })
})
