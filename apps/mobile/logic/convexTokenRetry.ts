/** Waits before each retry of a failed Convex token fetch: about 7.5 seconds in all. */
export const CONVEX_TOKEN_RETRY_DELAYS_MS = [500, 1000, 2000, 4000] as const

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Fetches the Clerk token for Convex, retrying a throw or a null with backoff.
 * ConvexProviderWithClerk turns a throw into null and, after one forced refetch, stops asking
 * until Clerk's sign-in or org changes. One failed fetch right after sign-in would then leave
 * a signed-in User with no Convex sign-in for good.
 * Gives up early with null once `isCurrent` turns false, so a replaced fetch stops asking Clerk.
 */
export const fetchConvexTokenWithRetry = async (
  fetchToken: () => Promise<string | null>,
  delaysMs: readonly number[] = CONVEX_TOKEN_RETRY_DELAYS_MS,
  sleep: (ms: number) => Promise<void> = wait,
  isCurrent: () => boolean = () => true,
): Promise<string | null> => {
  for (let attempt = 0; ; attempt++) {
    try {
      const token = await fetchToken()
      if (token) return token
    } catch (err) {
      if (attempt === delaysMs.length) console.warn('Convex token fetch failed after retries:', err)
    }
    if (attempt === delaysMs.length) return null
    await sleep(delaysMs[attempt])
    if (!isCurrent()) return null
  }
}

/**
 * Convex token fetches grouped by generation. A Retry or a sign-out starts a new one, and a fetch
 * from an older generation stops retrying and never reports, so it can't show or hide the error
 * for the fetch that replaced it.
 * Once a fetch has given up, the next one in its generation asks once with no backoff: Convex
 * follows a null with a forced refetch, and a second backoff would double the wait for the error.
 */
export const createConvexTokenFetches = (
  setTokenFetchFailed: (failed: boolean) => void,
  delaysMs: readonly number[] = CONVEX_TOKEN_RETRY_DELAYS_MS,
  sleep: (ms: number) => Promise<void> = wait,
) => {
  let generation = 0
  let gaveUpInGeneration: number | null = null
  return {
    /** Clears the error and drops every fetch still running. Returns the new generation. */
    restart: () => {
      generation += 1
      setTokenFetchFailed(false)
      return generation
    },
    fetch: async (fetchToken: () => Promise<string | null>) => {
      const own = generation
      const isCurrent = () => own === generation
      setTokenFetchFailed(false)
      const delays = gaveUpInGeneration === own ? [] : delaysMs
      const token = await fetchConvexTokenWithRetry(fetchToken, delays, sleep, isCurrent)
      if (!isCurrent()) return token
      gaveUpInGeneration = token === null ? own : null
      setTokenFetchFailed(token === null)
      return token
    },
  }
}

/**
 * Signs out from the Convex sign-in error. Ends the device session first: once Clerk signs out,
 * the open screen would otherwise send the User to the org it remembers instead of to sign-in.
 */
export const signOutAfterConvexSignInFailed = async (ports: {
  endDeviceSession: () => void
  clerkSignOut: () => Promise<unknown>
}) => {
  ports.endDeviceSession()
  try {
    await ports.clerkSignOut()
  } catch (err) {
    console.warn('Sign-out from the Convex sign-in error failed:', err)
  }
}
