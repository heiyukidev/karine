<template>
  <div class="w-[100vw] overflow-x-hidden">
    <router-view />
    <ToastHost />
    <ConfirmModal />
    <ImageViewerOverlay />
  </div>
</template>

<script lang="ts" setup>
import { watch, onMounted, ref } from 'vue'
import { useAuth, useUser } from '@clerk/vue'
import ConfirmModal from '@/components/atoms/ConfirmModal.vue'
import ImageViewerOverlay from '@/components/imageViewer/ImageViewerOverlay.vue'
import ToastHost from '@/components/atoms/ToastHost.vue'
import { useUserSync } from '@/hooks/sync.hooks'
import { useConvexAuth } from '@/hooks/useConvexAuth'
import { identifyUser, resetPostHogUser } from '@/hooks/posthog.hooks'
import { useMe } from '@/hooks/me.hooks'
import { appearance, applyAppearance } from '@/lib/appearance'

useConvexAuth()

const { isSignedIn, isLoaded } = useAuth()
const { user } = useUser()
const { syncUser, hasSynced, resetSyncState, lastSyncedUser } = useUserSync()

// Sync user on app mount if already authenticated
onMounted(async () => {
  if (isLoaded.value && isSignedIn.value && !hasSynced.value) {
    try {
      await syncUser()
    } catch (error) {
      console.error('Failed to sync user on mount:', error)
    }
  }
})

// Watch for authentication state changes and sync when user signs in
watch(
  [isLoaded, isSignedIn],
  async ([loaded, signedIn]) => {
    if (loaded && signedIn && !hasSynced.value) {
      try {
        await syncUser()
      } catch (error) {
        console.error('Failed to sync user after sign in:', error)
      }
    }
  },
  { immediate: true },
)

const lastIdentifiedConvexUserId = ref<string | null>(null)

watch(
  [isLoaded, isSignedIn, lastSyncedUser],
  ([loaded, signedIn, syncedUser]) => {
    if (loaded && signedIn && syncedUser) {
      const id = syncedUser._id
      if (id === lastIdentifiedConvexUserId.value) return
      identifyUser(id, {
        email: syncedUser.email,
        firstName: syncedUser.firstName || undefined,
        lastName: syncedUser.lastName || undefined,
      })
      lastIdentifiedConvexUserId.value = id
    } else if (loaded && !signedIn) {
      lastIdentifiedConvexUserId.value = null
      resetSyncState()
      resetPostHogUser()
    }
  },
  { immediate: true },
)

const me = useMe()

watch(
  () => me.value?.appearance,
  (saved) => {
    if (saved && saved !== appearance.value) applyAppearance(saved)
  },
  { immediate: true },
)
</script>
