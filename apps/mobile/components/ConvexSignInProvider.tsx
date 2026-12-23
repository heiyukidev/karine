import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '@clerk/clerk-expo'
import { ConvexProviderWithClerk } from 'convex/react-clerk'
import { convex } from '@/lib/convexClient'
import { createConvexTokenFetches } from '@/logic/convexTokenRetry'

type GetToken = ReturnType<typeof useAuth>['getToken']
type ConvexTokenFetches = ReturnType<typeof createConvexTokenFetches>

type ConvexSignIn = {
  /** The last Convex token fetch gave up after its retries. */
  tokenFetchFailed: boolean
  fetchToken: ConvexTokenFetches['fetch']
  retry: () => void
}

const ConvexSignInContext = createContext<ConvexSignIn>({
  tokenFetchFailed: false,
  fetchToken: (fetchToken) => fetchToken(),
  retry: () => {},
})

/** Clerk's useAuth with a getToken that retries before giving Convex a null. Module level, so ConvexProviderWithClerk builds its auth hook once. */
const useAuthWithTokenRetry = () => {
  const auth = useAuth()
  const { fetchToken } = useContext(ConvexSignInContext)
  const clerkGetToken = auth.getToken
  const getToken = useCallback<GetToken>(
    (options) => fetchToken(() => clerkGetToken(options)),
    [clerkGetToken, fetchToken],
  )
  return { ...auth, getToken }
}

/**
 * Convex settles on signed out after its token fetch gave up, while Clerk is still signed in.
 * Convex's own isLoading can't tell this apart from the moment right after sign-in, so the screen reads this instead.
 */
export const useConvexSignIn = () => {
  const { tokenFetchFailed, retry } = useContext(ConvexSignInContext)
  return { tokenFetchFailed, retry }
}

export const ConvexSignInProvider = ({ children }: { children: ReactNode }) => {
  const { isSignedIn } = useAuth()
  const [tokenFetchFailed, setTokenFetchFailed] = useState(false)
  const [fetches] = useState(() => createConvexTokenFetches(setTokenFetchFailed))
  const [providerGeneration, setProviderGeneration] = useState(0)
  // Remounting the Convex provider makes it ask Clerk for a token again.
  const retry = useCallback(() => setProviderGeneration(fetches.restart()), [fetches])
  // The error belongs to the signed-out session, so the next sign-in starts without it.
  useEffect(() => {
    if (isSignedIn === false) fetches.restart()
  }, [isSignedIn, fetches])
  const value = useMemo(
    () => ({ tokenFetchFailed, fetchToken: fetches.fetch, retry }),
    [tokenFetchFailed, fetches, retry],
  )
  return (
    <ConvexSignInContext.Provider value={value}>
      <ConvexProviderWithClerk key={providerGeneration} client={convex} useAuth={useAuthWithTokenRetry}>
        {children}
      </ConvexProviderWithClerk>
    </ConvexSignInContext.Provider>
  )
}
