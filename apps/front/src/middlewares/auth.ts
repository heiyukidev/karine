import axios from 'axios'
import { ConvexHttpClient } from 'convex/browser'
import type { FunctionReference } from 'convex/server'
import type { NavigationGuard } from 'vue-router'
import { syncUserToBackend } from '@/hooks/sync.hooks'
import { getPostAuthLandingPath } from '@/logic/home'
import { settingsEntryLocation } from '@/logic/settingsEntry'

const url =
  import.meta.env.VITE_API_URL || 'https://api.karine.invalid'

/**
 * Wait for Clerk to be loaded and return auth state
 */
export const waitForClerk = (): Promise<boolean> => {
  return new Promise((resolve) => {
    // Check if Clerk is already loaded
    if (window.Clerk?.loaded) {
      resolve(!!window.Clerk.session)
      return
    }

    // Poll for Clerk to be loaded (max 5 seconds)
    let attempts = 0
    const maxAttempts = 10
    const interval = setInterval(() => {
      attempts++
      if (window.Clerk?.loaded) {
        clearInterval(interval)
        resolve(!!window.Clerk.session)
      } else if (attempts >= maxAttempts) {
        clearInterval(interval)
        resolve(false)
      }
    }, 500)
  })
}

/**
 * Create an axios instance with Clerk authentication token
 * Note: This is async because Clerk tokens are retrieved asynchronously
 */
export const getAxiosInstance = async () => {
  let token: string | null = null

  if (window.Clerk?.session) {
    token = await window.Clerk.session.getToken()
  }

  return axios.create({
    baseURL: `${url}/v1/`,
    headers: {
      Authorization: token ? `Bearer ${token}` : '',
    },
  })
}

/**
 * Create an axios instance without authentication (for public endpoints)
 */
export const getPublicAxiosInstance = () => {
  return axios.create({
    baseURL: `${url}/v1/`,
  })
}

export const fetchConvexUserProfile = async () => {
  const clerk = window.Clerk
  if (!clerk?.session) return null

  const token = (await clerk.session.getToken({ template: 'convex' })) ?? (await clerk.session.getToken())
  if (!token) return null

  const client = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL)
  client.setAuth(token)

  return await client.query('users:getCurrentUserProfile' as unknown as FunctionReference<'query'>, {})
}

/**
 * `/settings` has no org in the path. Send it to Account on the inbox list
 * instead of the unknown-page redirect.
 */
export const redirectToSettings: NavigationGuard = async (to, _from, next) => {
  const isSignedIn = await waitForClerk()
  if (!isSignedIn) {
    next('/?redirect_to=' + encodeURIComponent(to.fullPath))
    return
  }

  let teams: Array<{ _id?: string; id?: string; isDeletable?: boolean; orgId?: string; org?: { id?: string } }> = []
  try {
    const syncResult = await syncUserToBackend()
    teams = syncResult?.teams ?? []
  } catch (error) {
    console.error('Error syncing user data:', error)
  }

  if (teams.length === 0) {
    try {
      const profile = await fetchConvexUserProfile()
      teams = profile?.teams ?? []
    } catch (error) {
      console.error('Error fetching Convex user profile:', error)
    }
  }

  const target = settingsEntryLocation(teams, to.query)
  if (target) {
    next(target)
    return
  }

  next('/onboarding/create-org')
}

/**
 * Route guard: Only allow authenticated users
 */
export const checkShouldBeAuthenticated = async (
  to: { fullPath: string },
  _: unknown,
  next: (options?: string | { name: string; params?: { orgId: string; teamId: string } }) => void,
) => {
  const isSignedIn = await waitForClerk()

  if (isSignedIn) {
    next()
    return
  }

  next('/?redirect_to=' + encodeURIComponent(to.fullPath))
}

/**
 * Route guard: Only allow unauthenticated users (redirect signed-in users away)
 */
export const checkShouldNotBeAuthenticated = async (
  _: unknown,
  __: unknown,
  next: (options?: string | { name: string; params?: { orgId: string; teamId: string } }) => void,
) => {
  const isSignedIn = await waitForClerk()

  if (!isSignedIn) {
    next()
    return
  }

  let syncResult: Awaited<ReturnType<typeof syncUserToBackend>> | null = null
  try {
    syncResult = await syncUserToBackend()
  } catch (error) {
    console.error('Error syncing user data:', error)
  }

  if (syncResult) {
    if (syncResult.teams && syncResult.teams.length > 0) {
      const homePath = getPostAuthLandingPath(syncResult.teams)
      if (homePath) {
        next(homePath)
        return
      }
    }
  }

  try {
    const profile = await fetchConvexUserProfile()
    if (profile?.teams && profile.teams.length > 0) {
      const homePath = getPostAuthLandingPath(profile.teams)
      if (homePath) {
        next(homePath)
        return
      }
    }
  } catch (error) {
    console.error('Error fetching Convex user profile:', error)
  }

  next('/onboarding/create-org')
}
