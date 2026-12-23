import { effectScope, nextTick } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { isConvexAuthenticated, useConvexAuth } from './useConvexAuth'

const auth = vi.hoisted(() => ({ isSignedIn: { value: true as boolean | undefined } }))
const convex = vi.hoisted(() => ({ setAuth: vi.fn(), clearAuth: vi.fn() }))

vi.mock('@clerk/vue', async () => {
  const { ref: vueRef } = await import('vue')
  const isSignedIn = vueRef<boolean | undefined>(true)
  auth.isSignedIn = isSignedIn
  return {
    useAuth: () => ({ isSignedIn, isLoaded: vueRef(true), getToken: vueRef(async () => 'token') }),
  }
})
vi.mock('convex-vue', () => ({
  useConvexClient: () => ({ setAuth: convex.setAuth, client: { clearAuth: convex.clearAuth } }),
}))

describe('Signing out of Clerk', () => {
  it('clears the Convex auth token, so queries stop running as the old User', async () => {
    const scope = effectScope()
    scope.run(() => useConvexAuth())
    expect(convex.setAuth).toHaveBeenCalledTimes(1)
    isConvexAuthenticated.value = true

    auth.isSignedIn.value = false
    await nextTick()

    expect(convex.clearAuth).toHaveBeenCalledTimes(1)
    expect(isConvexAuthenticated.value).toBe(false)
    scope.stop()
  })
})
