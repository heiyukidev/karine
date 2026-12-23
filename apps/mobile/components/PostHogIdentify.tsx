import { useEffect, useRef } from 'react'
import { useAuth } from '@clerk/clerk-expo'
import { usePostHog } from 'posthog-react-native'
import { useQuery } from 'convex/react'
import { compact } from 'lodash'
import { api } from '@convex/api'

/**
 * Binds PostHog person to Convex user id after profile is available (same contract as web).
 */
export function PostHogIdentify() {
  const { isSignedIn } = useAuth()
  const posthog = usePostHog()
  const profile = useQuery(api.users.getCurrentUserProfile, isSignedIn ? {} : 'skip')
  const lastId = useRef<string | null>(null)

  useEffect(() => {
    if (!isSignedIn) {
      if (lastId.current !== null) {
        lastId.current = null
        posthog.reset()
      }
      return
    }
    if (!profile) return

    const id = profile._id as string
    if (id === lastId.current) return

    const name = compact([profile.firstName, profile.lastName]).join(' ').trim()
    posthog.identify(id, {
      ...(profile.email ? { email: profile.email } : {}),
      ...(name ? { name } : {}),
    })
    lastId.current = id
  }, [isSignedIn, posthog, profile])

  return null
}
