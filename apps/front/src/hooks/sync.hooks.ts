import { ref } from 'vue'
import { useUser, useAuth } from '@clerk/vue'
import { useConvexMutation } from 'convex-vue'
import { ConvexHttpClient } from 'convex/browser'
import type { FunctionReturnType } from 'convex/server'
import { map } from 'lodash'
import { api } from '@convex/api'
import type { User } from '@/types/User'
import type { Team } from '@/types/Team'

type SyncResult = FunctionReturnType<typeof api.users.syncForCurrentUser>

export interface SyncResponse {
  user: User
  teams: Team[]
  isNewUser: boolean
}

const hasSynced = ref(false)
const syncInProgress = ref(false)
const lastSyncedUser = ref<SyncResult['user'] | null>(null)

const mapSyncResult = (result: SyncResult): SyncResponse => {
  const user: User = {
    _id: result.user._id,
    clerkId: result.user.clerkId,
    email: result.user.email,
    firstName: result.user.firstName,
    lastName: result.user.lastName,
    pictureUrl: result.user.pictureUrl,
    appearance: result.user.appearance ?? 'light',
    shareUpdateChannel: result.user.shareUpdateChannel ?? 'push',
    teams: map(
      result.teams,
      (team): Team => ({
        _id: team._id,
        id: team._id,
        name: team.name,
        pictureUrl: team.pictureUrl,
        isDeletable: team.isDeletable,
        orgId: team.orgId,
        isActive: true,
      }),
    ),
  }
  return { user, teams: user.teams, isNewUser: result.isNewUser }
}

export function useUserSync() {
  const { user: clerkUser, isLoaded: isUserLoaded } = useUser()
  const { isSignedIn } = useAuth()
  const { mutate } = useConvexMutation(api.users.syncForCurrentUser)

  const syncUser = async (): Promise<SyncResponse | null> => {
    if (syncInProgress.value) return null
    if (!isUserLoaded.value || !isSignedIn.value || !clerkUser.value) return null

    syncInProgress.value = true

    try {
      const result = await mutate({})
      hasSynced.value = true
      lastSyncedUser.value = result.user
      return mapSyncResult(result)
    } catch (error) {
      console.error('Error syncing user:', error)
      throw error
    } finally {
      syncInProgress.value = false
    }
  }

  const forceSyncUser = async (): Promise<SyncResponse | null> => {
    hasSynced.value = false
    return syncUser()
  }

  const resetSyncState = () => {
    hasSynced.value = false
    syncInProgress.value = false
    lastSyncedUser.value = null
  }

  return {
    syncUser,
    forceSyncUser,
    resetSyncState,
    hasSynced,
    syncInProgress,
    lastSyncedUser,
  }
}

export async function syncUserToBackend(): Promise<SyncResponse | null> {
  const clerk = (
    window as {
      Clerk?: {
        loaded?: boolean
        session?: {
          getToken: (opts: { template: string }) => Promise<string | null>
        }
        user?: unknown
      }
    }
  ).Clerk

  if (!clerk?.loaded || !clerk.session || !clerk.user) return null

  try {
    const token = await clerk.session.getToken({ template: 'convex' })
    if (!token) return null

    const client = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL)
    client.setAuth(token)

    const result = await client.mutation(api.users.syncForCurrentUser, {})
    return mapSyncResult(result)
  } catch (error) {
    console.error('Error syncing user to backend:', error)
    throw error
  }
}
