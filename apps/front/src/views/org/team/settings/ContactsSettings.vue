<template>
  <div class="max-w-2xl mx-auto px-4 py-6 space-y-6">
    <div>
      <h1 class="text-3xl font-serif font-normal tracking-tight text-primary">Contacts</h1>
      <p class="text-base md:text-sm leading-relaxed text-secondary mt-1">
        Invite people to collaborate and share tasks into their Shared Inbox.
      </p>
    </div>

    <section v-if="tokenPreview && tokenPreview.status === 'refused'" class="rounded-lg border bg-card p-4 space-y-3">
      <h2 class="text-base font-semibold text-primary">Contact invite</h2>
      <p class="text-sm leading-relaxed text-secondary">You declined this invite.</p>
    </section>

    <section
      v-else-if="tokenPreview && tokenPreview.status === 'pending'"
      class="rounded-lg border border-accent/40 bg-accent-subtle p-4 space-y-3"
    >
      <h2 class="text-base font-semibold text-primary">Contact invite</h2>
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

    <section class="rounded-lg border border-subtle p-4 space-y-4">
      <h2 class="text-base font-semibold text-primary">Share update notifications</h2>
      <p class="text-sm leading-relaxed text-secondary">
        How you want to be notified when someone updates a shared task.
      </p>
      <div class="grid gap-2">
        <label
          v-for="option in channelOptions"
          :key="option.value"
          class="flex items-center gap-3 min-h-11 px-3 rounded-lg border cursor-pointer hover:bg-hover"
          :class="selectedChannel === option.value ? 'border-accent/60 bg-accent/5' : ''"
        >
          <input
            v-model="selectedChannel"
            type="radio"
            name="shareUpdateChannel"
            :value="option.value"
            class="accent-accent"
            :disabled="isUpdatingChannel"
            @change="handleChannelChange"
          />
          <span class="text-base text-primary">{{ option.label }}</span>
        </label>
      </div>
    </section>

    <section v-if="inboundPending.length > 0" class="rounded-lg border border-subtle p-4 space-y-3">
      <h2 class="text-base font-semibold text-primary">Pending invites</h2>
      <div
        v-for="invite in inboundPending"
        :key="invite._id"
        class="flex flex-wrap items-center justify-between gap-3 py-2 border-b border-subtle last:border-0"
      >
        <div class="min-w-0">
          <p class="text-base text-primary">{{ invite.inviterDisplayName }}</p>
          <p class="text-sm text-tertiary">Wants to connect with you</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="min-h-11 px-3 py-2 rounded-md text-sm bg-accent text-on-accent hover:bg-accent/90"
            :disabled="isInviteActionPending"
            @click="acceptInboundInvite(invite._id)"
          >
            Accept
          </button>
          <button
            type="button"
            class="min-h-11 px-3 py-2 rounded-md text-sm border border-line text-primary hover:bg-hover"
            :disabled="isInviteActionPending"
            @click="refuseInboundInvite(invite._id)"
          >
            Refuse
          </button>
        </div>
      </div>
    </section>

    <section class="rounded-lg border border-subtle p-4 space-y-3">
      <h2 class="text-base font-semibold text-primary">Add contact</h2>
      <form class="flex flex-wrap gap-2" @submit.prevent="handleInvite">
        <input
          v-model="inviteEmail"
          type="email"
          required
          placeholder="email@example.com"
          class="min-w-0 flex-1 basis-48 min-h-11 rounded-lg border bg-hover px-3 text-base text-primary placeholder:text-tertiary focus:outline-none focus:ring-2 focus:ring-focus/50"
        />
        <button
          type="submit"
          class="min-h-11 px-4 py-2 rounded-md text-base bg-accent text-on-accent hover:bg-accent/90 disabled:opacity-50"
          :disabled="isInviting || !trim(inviteEmail)"
        >
          Invite
        </button>
      </form>
    </section>

    <section class="rounded-lg border border-subtle p-4 space-y-3">
      <h2 class="text-base font-semibold text-primary">Contacts</h2>
      <p v-if="acceptedContacts.length === 0" class="text-sm text-tertiary">No contacts yet.</p>
      <div
        v-for="contact in acceptedContacts"
        :key="contact._id"
        class="flex items-center justify-between gap-3 py-2 border-b border-subtle last:border-0"
      >
        <span class="text-base text-primary truncate">{{ contact.inviteeEmail }}</span>
        <button
          type="button"
          class="min-h-11 px-3 py-2 rounded-md text-sm text-danger hover:bg-danger/10"
          :disabled="isRemovingContact"
          @click="handleRemove(contact._id, contact.inviteeEmail)"
        >
          Remove
        </button>
      </div>
    </section>

    <section v-if="pendingOutbound.length > 0" class="rounded-lg border border-subtle p-4 space-y-3">
      <h2 class="text-base font-semibold text-primary">Outbound pending</h2>
      <div
        v-for="contact in pendingOutbound"
        :key="contact._id"
        class="flex flex-wrap items-center justify-between gap-3 py-2 border-b border-subtle last:border-0"
      >
        <span class="min-w-0 text-base text-primary truncate">{{ contact.inviteeEmail }}</span>
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="min-h-11 px-3 py-2 rounded-md text-sm border border-line text-primary hover:bg-hover"
            :disabled="isResending"
            @click="handleResend(contact._id)"
          >
            Resend
          </button>
          <button
            type="button"
            class="min-h-11 px-3 py-2 rounded-md text-sm text-danger hover:bg-danger/10"
            :disabled="isCancelling"
            @click="handleCancel(contact._id)"
          >
            Cancel
          </button>
        </div>
      </div>
    </section>

    <section v-if="refusedContacts.length > 0" class="rounded-lg border border-subtle p-4 space-y-3">
      <h2 class="text-base font-semibold text-primary">Refused</h2>
      <div
        v-for="contact in refusedContacts"
        :key="contact._id"
        class="flex flex-wrap items-center justify-between gap-3 py-2 border-b border-subtle last:border-0"
      >
        <div class="min-w-0">
          <p class="text-base text-primary truncate">{{ contact.inviteeEmail }}</p>
          <p v-if="contact.cooldownLabel" class="text-sm text-tertiary">
            {{ contact.cooldownLabel }}
          </p>
        </div>
        <button
          type="button"
          class="min-h-11 px-3 py-2 rounded-md text-sm border border-line text-primary hover:bg-hover disabled:opacity-50"
          :disabled="isInviting || (contact.cooldownEndsAt !== undefined && contact.cooldownEndsAt > Date.now())"
          @click="handleReinvite(contact.inviteeEmail)"
        >
          Invite again
        </button>
      </div>
    </section>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { trim } from 'lodash'
import {
  contactActionErrorMessage,
  createContactsChrome,
  resolveContactsChromeView,
  type ShareUpdateChannel,
} from '@karine/task-logic/contacts-chrome'
import type { Id } from '@convex/dataModel'
import { webSharePresent } from '@/logic/sharePresentWeb'
import {
  useAcceptContactInvite,
  useCancelContactInvite,
  useInboundPendingContacts,
  useInviteContactByEmail,
  useInvitePreviewByToken,
  useOutboundContacts,
  useRefuseContactInvite,
  useRemoveContact,
  useResendContactInvite,
} from '@/hooks/contacts.hooks'
import { useShareUpdateChannel, useUpdateShareUpdateChannel } from '@/hooks/shareUpdateChannel.hooks'

const route = useRoute()
const router = useRouter()

const inviteToken = computed(() => {
  const token = route.query.token
  return typeof token === 'string' ? trim(token) : undefined
})

const { preview: tokenPreview } = useInvitePreviewByToken(inviteToken)
const { contacts } = useOutboundContacts()
const { inboundPending } = useInboundPendingContacts()

const inviteEmail = ref('')
const isInviting = ref(false)
const isResending = ref(false)
const isCancelling = ref(false)
const isRemovingContact = ref(false)
const isInviteActionPending = ref(false)
const isUpdatingChannel = ref(false)

const savedChannel = useShareUpdateChannel()
const selectedChannel = ref<ShareUpdateChannel>(savedChannel.value)
watch(
  savedChannel,
  (channel) => {
    selectedChannel.value = channel
  },
  { immediate: true },
)
const updateShareUpdateChannel = useUpdateShareUpdateChannel()

const inviteByEmail = useInviteContactByEmail()
const resendInvite = useResendContactInvite()
const cancelInvite = useCancelContactInvite()
const acceptInvite = useAcceptContactInvite()
const refuseInvite = useRefuseContactInvite()
const removeContact = useRemoveContact()

const chrome = computed(() =>
  createContactsChrome<Id<'contacts'>>({
    ports: {
      inviteByEmail: ({ email }) => inviteByEmail(email),
      resendInvite: ({ contactId }) => resendInvite(contactId),
      cancelInvite: ({ contactId }) => cancelInvite(contactId),
      acceptInvite: ({ contactId }) => acceptInvite({ contactId: contactId }),
      refuseInvite: ({ contactId }) => refuseInvite({ contactId: contactId }),
      removeContact: ({ contactId }) => removeContact(contactId),
      updateShareChannel: ({ channel }) => updateShareUpdateChannel(channel),
    },
    present: webSharePresent,
  }),
)

const view = computed(() => resolveContactsChromeView({ contacts: contacts.value }))
const acceptedContacts = computed(() => view.value.accepted)
const pendingOutbound = computed(() => view.value.outboundPending)
const refusedContacts = computed(() => view.value.refused)
const channelOptions = computed(() => view.value.channelOptions)

const clearInviteTokenFromUrl = async () => {
  if (!inviteToken.value) return
  const nextQuery = { ...route.query }
  delete nextQuery.token
  await router.replace({ query: nextQuery })
}

const handleChannelChange = async () => {
  isUpdatingChannel.value = true
  try {
    await chrome.value.setChannel(selectedChannel.value)
  } finally {
    isUpdatingChannel.value = false
  }
}

const handleInvite = async () => {
  isInviting.value = true
  try {
    const outcome = await chrome.value.invite(inviteEmail.value)
    if (outcome.kind === 'done') {
      inviteEmail.value = ''
    }
  } finally {
    isInviting.value = false
  }
}

const handleReinvite = async (email: string) => {
  isInviting.value = true
  try {
    await chrome.value.invite(email)
  } finally {
    isInviting.value = false
  }
}

const handleResend = async (contactId: Id<'contacts'>) => {
  isResending.value = true
  try {
    await chrome.value.resend(contactId)
  } finally {
    isResending.value = false
  }
}

const handleCancel = async (contactId: Id<'contacts'>) => {
  isCancelling.value = true
  try {
    await chrome.value.cancel(contactId)
  } finally {
    isCancelling.value = false
  }
}

const handleRemove = async (contactId: Id<'contacts'>, label: string) => {
  isRemovingContact.value = true
  try {
    await chrome.value.remove(contactId, label)
  } finally {
    isRemovingContact.value = false
  }
}

const acceptInboundInvite = async (contactId: Id<'contacts'>) => {
  isInviteActionPending.value = true
  try {
    await chrome.value.accept(contactId)
  } finally {
    isInviteActionPending.value = false
  }
}

const refuseInboundInvite = async (contactId: Id<'contacts'>) => {
  isInviteActionPending.value = true
  try {
    await chrome.value.refuse(contactId)
  } finally {
    isInviteActionPending.value = false
  }
}

const acceptTokenInvite = async () => {
  if (!inviteToken.value) return
  isInviteActionPending.value = true
  try {
    await acceptInvite({ token: inviteToken.value })
    await clearInviteTokenFromUrl()
    webSharePresent.toast('Invite accepted')
  } catch (error) {
    webSharePresent.alert('Error', contactActionErrorMessage(error, 'Unable to accept invite.'))
  } finally {
    isInviteActionPending.value = false
  }
}

const refuseTokenInvite = async () => {
  if (!inviteToken.value) return
  isInviteActionPending.value = true
  try {
    await refuseInvite({ token: inviteToken.value })
    await clearInviteTokenFromUrl()
    webSharePresent.toast('Invite declined')
  } catch (error) {
    webSharePresent.alert('Error', contactActionErrorMessage(error, 'Unable to decline invite.'))
  } finally {
    isInviteActionPending.value = false
  }
}
</script>
