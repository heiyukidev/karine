<template>
  <div class="max-w-2xl mx-auto px-4 py-6 space-y-6">
    <section class="rounded-lg border bg-card p-4">
      <div class="flex flex-wrap items-center justify-between gap-4 min-h-11">
        <div class="flex-1 basis-40 min-w-0">
          <h2 class="text-base font-medium text-primary">Appearance</h2>
          <p class="text-sm leading-relaxed text-secondary mt-1">Light or dark, on every device you sign in on.</p>
        </div>
        <div
          role="radiogroup"
          aria-label="Appearance"
          class="flex rounded-md border bg-app p-0.5"
          @keydown.left.prevent="handleAppearanceArrow"
          @keydown.right.prevent="handleAppearanceArrow"
          @keydown.up.prevent="handleAppearanceArrow"
          @keydown.down.prevent="handleAppearanceArrow"
        >
          <button
            v-for="option in appearanceOptions"
            :key="option.value"
            :ref="(el) => (appearanceButtons[option.value] = el as HTMLButtonElement | null)"
            type="button"
            role="radio"
            :aria-checked="appearance === option.value"
            :tabindex="appearance === option.value ? 0 : -1"
            class="min-h-11 md:min-h-8 px-3 rounded-sm text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            :class="
              appearance === option.value ? 'bg-card text-primary shadow-knob' : 'text-secondary hover:text-primary'
            "
            @click="handleAppearance(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
      </div>
    </section>

    <ReviewTimesSettings />

    <!-- `safe`, so a card wider than the page scrolls from its left edge instead of losing it. -->
    <div class="flex max-w-full justify-[safe_center] overflow-x-auto">
      <UserProfile routing="hash" :appearance="clerkAppearance" />
    </div>

    <section class="rounded-lg border bg-card p-4">
      <h2 class="text-base font-medium text-primary">Delete account</h2>
      <p class="text-sm leading-relaxed text-secondary mt-1">
        Deletes your tasks, lists, habits, reminders and uploaded files, then signs you out. Tasks in lists you share
        with others stay in that list and pass to another member; delete them first if you want them gone.
      </p>
      <p v-if="deleteError" class="text-sm text-danger mt-2" role="alert">{{ deleteError }}</p>
      <button
        type="button"
        class="mt-3 min-h-11 md:min-h-8 px-3 rounded-md text-sm font-medium text-danger border border-danger/40 hover:bg-danger/10 disabled:opacity-60"
        :disabled="isDeleting"
        @click="handleDeleteAccount"
      >
        {{ isDeleting ? 'Deleting…' : 'Delete account' }}
      </button>
    </section>
  </div>
</template>

<script lang="ts" setup>
import { ref } from 'vue'
import { UserProfile, useClerk } from '@clerk/vue'
import { presentConfirm } from '@/composables/useConfirmDialog'
import { useDeleteCurrentUser } from '@/hooks/accountDeletion.hooks'
import ReviewTimesSettings from './ReviewTimesSettings.vue'
import { useUpdateAppearance } from '@/hooks/appearance.hooks'
import { appearance, applyAppearance, type Appearance } from '@/lib/appearance'
import { useClerkAppearance } from '@/lib/clerk-appearance'

const clerk = useClerk()
const deleteCurrentUser = useDeleteCurrentUser()
const isDeleting = ref(false)
const deleteError = ref('')

const clerkAppearance = useClerkAppearance()
const updateAppearance = useUpdateAppearance()
const appearanceOptions: { value: Appearance; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

const appearanceButtons: Partial<Record<Appearance, HTMLButtonElement | null>> = {}

// Save even when the choice is already on screen: an account without one reads as light until the dark migration runs.
const handleAppearance = async (next: Appearance) => {
  const previous = appearance.value
  applyAppearance(next)
  try {
    await updateAppearance(next)
  } catch (error) {
    console.error('Failed to save appearance:', error)
    applyAppearance(previous)
  }
}

// Two options, so every arrow key moves to the other one, as radio groups do.
const handleAppearanceArrow = async () => {
  const next: Appearance = appearance.value === 'light' ? 'dark' : 'light'
  appearanceButtons[next]?.focus()
  await handleAppearance(next)
}

const handleDeleteAccount = async () => {
  if (isDeleting.value) {
    return
  }
  const confirmed = await presentConfirm({
    title: 'Delete your account?',
    body: 'Your tasks, lists, habits and files are deleted for good. This cannot be undone.',
    destructive: true,
  })
  if (!confirmed) {
    return
  }
  isDeleting.value = true
  deleteError.value = ''
  try {
    await deleteCurrentUser()
    await clerk.value?.signOut({ redirectUrl: '/' })
  } catch (error) {
    console.error('Failed to delete account:', error)
    deleteError.value = 'Your account could not be deleted. Try again, or contact support.'
    isDeleting.value = false
  }
}
</script>
