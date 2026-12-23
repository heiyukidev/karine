<template>
  <div class="min-h-screen bg-app text-primary">
    <header class="px-4 py-6 md:px-8">
      <router-link to="/org" class="inline-flex items-center gap-2 min-h-11">
        <img src="/img/logo.png" alt="Karine" class="h-8 w-auto" />
      </router-link>
    </header>

    <main class="px-4 pb-12 md:px-8">
      <div class="max-w-2xl mx-auto py-6 space-y-6">
        <div>
          <h1 class="text-xl font-semibold text-primary">Contact invite</h1>
          <p class="text-base leading-relaxed text-secondary mt-1">Accept or decline a contact invitation on Karine.</p>
        </div>

        <section v-if="!inviteToken" class="rounded-lg border bg-card p-4 space-y-3">
          <p class="text-base leading-relaxed text-secondary">
            This invite link is missing a token. Check your email for the full invitation link.
          </p>
          <router-link
            to="/org"
            class="inline-flex items-center min-h-11 px-4 py-2 rounded-md text-base text-accent hover:text-accent/80 transition-colors"
          >
            Go to Karine
          </router-link>
        </section>

        <section v-else-if="showDeclined" class="rounded-lg border bg-card p-4 space-y-3">
          <p class="text-base leading-relaxed text-secondary">You declined this invite.</p>
          <router-link
            to="/org"
            class="inline-flex items-center min-h-11 px-4 py-2 rounded-md text-base text-accent hover:text-accent/80 transition-colors"
          >
            Go to Karine
          </router-link>
        </section>

        <section
          v-else-if="isPending || (isInviteActionPending && !tokenPreview)"
          class="rounded-lg border bg-card p-4"
        >
          <p class="text-base text-secondary">Loading invite…</p>
        </section>

        <section v-else-if="!tokenPreview" class="rounded-lg border bg-card p-4 space-y-3">
          <p class="text-base leading-relaxed text-secondary">This invite link is invalid or has expired.</p>
          <router-link
            to="/org"
            class="inline-flex items-center min-h-11 px-4 py-2 rounded-md text-base text-accent hover:text-accent/80 transition-colors"
          >
            Go to Karine
          </router-link>
        </section>

        <section v-else class="rounded-lg border border-accent/40 bg-accent-subtle p-4 space-y-3">
          <h2 class="text-base font-medium text-primary">Contact invite</h2>
          <p class="text-sm leading-relaxed text-secondary">
            <strong>{{ tokenPreview.inviterDisplayName }}</strong> invited you to connect on Karine.
          </p>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="min-h-11 px-4 py-2 rounded-md text-base bg-accent text-on-accent hover:bg-accent/90 transition-colors"
              :disabled="isInviteActionPending"
              @click="acceptTokenInvite"
            >
              Accept
            </button>
            <button
              type="button"
              class="min-h-11 px-4 py-2 rounded-md text-base border border-line text-primary hover:bg-hover transition-colors"
              :disabled="isInviteActionPending"
              @click="refuseTokenInvite"
            >
              Refuse
            </button>
          </div>
        </section>
      </div>
    </main>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { notify } from '@/lib/toast'
import { get, trim } from 'lodash'
import { contactActionErrorMessage } from '@karine/task-logic/contacts-chrome'
import { useAcceptContactInvite, useInvitePreviewByToken, useRefuseContactInvite } from '@/hooks/contacts.hooks'

const route = useRoute()
const router = useRouter()

const inviteToken = computed(() => {
  const token = route.query.token
  return typeof token === 'string' ? trim(token) : undefined
})

const { preview: tokenPreview, isPending } = useInvitePreviewByToken(inviteToken)

const acceptInvite = useAcceptContactInvite()
const refuseInvite = useRefuseContactInvite()
const isInviteActionPending = ref(false)
const declinedLocally = ref(false)
const showDeclined = computed(() => declinedLocally.value || get(tokenPreview.value, 'status') === 'refused')

const navigateAfterAction = async () => {
  await router.replace('/org')
}

const acceptTokenInvite = async () => {
  if (!inviteToken.value) return
  isInviteActionPending.value = true
  try {
    await acceptInvite({ token: inviteToken.value })
    notify({ title: 'Accepted', text: 'Contact invite accepted', type: 'success' })
    await navigateAfterAction()
  } catch (error) {
    notify({
      title: 'Error',
      text: contactActionErrorMessage(error, 'Failed to accept invite'),
      type: 'error',
    })
  } finally {
    isInviteActionPending.value = false
  }
}

const refuseTokenInvite = async () => {
  if (!inviteToken.value) return
  isInviteActionPending.value = true
  try {
    await refuseInvite({ token: inviteToken.value })
    declinedLocally.value = true
    notify({ title: 'You declined this invite', type: 'success' })
  } catch (error) {
    notify({
      title: 'Error',
      text: contactActionErrorMessage(error, 'Failed to decline invite'),
      type: 'error',
    })
  } finally {
    isInviteActionPending.value = false
  }
}
</script>
