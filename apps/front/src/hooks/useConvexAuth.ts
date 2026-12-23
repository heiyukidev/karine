import { ref, watch, onScopeDispose } from 'vue'
import { useAuth } from '@clerk/vue'
import { useConvexClient } from 'convex-vue'

export const isConvexAuthenticated = ref(false)

const MAX_AUTH_RETRIES = 5
const AUTH_RETRY_MS = 400

export const useConvexAuth = () => {
  const { isSignedIn, isLoaded, getToken } = useAuth()
  const convexClient = useConvexClient()
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let retries = 0

  const clearRetry = () => {
    if (retryTimer !== undefined) {
      clearTimeout(retryTimer)
      retryTimer = undefined
    }
  }

  const setupAuth = () => {
    convexClient.setAuth(
      async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
        if (!isSignedIn.value) return null

        try {
          const token = await getToken.value({
            template: 'convex',
            skipCache: forceRefreshToken,
          })
          return token ?? null
        } catch {
          return null
        }
      },
      (isAuthenticated: boolean) => {
        isConvexAuthenticated.value = isAuthenticated
        if (isAuthenticated) {
          retries = 0
          clearRetry()
          return
        }

        if (!isSignedIn.value) return
        if (retries >= MAX_AUTH_RETRIES) {
          console.warn('Convex auth failed — token may be expired or invalid')
          return
        }

        retries += 1
        clearRetry()
        retryTimer = setTimeout(() => {
          if (isSignedIn.value && !isConvexAuthenticated.value) {
            setupAuth()
          }
        }, AUTH_RETRY_MS * retries)
      },
    )
  }

  watch(
    [isLoaded, isSignedIn],
    ([loaded, signedIn]) => {
      if (!loaded) return

      if (signedIn) {
        retries = 0
        setupAuth()
      } else {
        clearRetry()
        retries = 0
        isConvexAuthenticated.value = false
        convexClient.client.clearAuth()
      }
    },
    { immediate: true },
  )

  onScopeDispose(() => {
    clearRetry()
  })
}
