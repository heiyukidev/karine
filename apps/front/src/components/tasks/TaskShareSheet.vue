<template>
  <RekaModal v-model:isOpen="isOpen">
    <template #title>Share task</template>
    <template #description>
      <span v-if="delegateSummary" class="text-accent font-medium">{{ delegateSummary }}</span>
      <span v-else>Share this task with a contact.</span>
    </template>
    <template #content>
      <div class="mt-4 space-y-5 min-w-[min(100vw-2rem,24rem)]">
        <section v-if="view.sharedContacts.length > 0" class="space-y-2">
          <h3 class="text-sm font-medium text-secondary">Delegates</h3>
          <div
            v-for="delegate in view.sharedContacts"
            :key="delegate.membershipId"
            class="flex items-center justify-between gap-3 py-2 border-b border-subtle last:border-0"
          >
            <div class="min-w-0">
              <p class="text-base text-primary truncate">{{ delegate.label }}</p>
              <p v-if="delegate.myDoneAt" class="text-sm text-success">My Done</p>
            </div>
            <button
              type="button"
              class="min-h-11 px-3 py-2 rounded-md text-sm text-danger hover:bg-danger/10"
              :disabled="isUnsharing"
              @click="handleUnshare(delegate)"
            >
              Unshare
            </button>
          </div>
        </section>

        <section class="space-y-2">
          <h3 class="text-sm font-medium text-secondary">Add contact</h3>
          <p v-if="view.availableContacts.length === 0" class="text-sm text-tertiary">
            {{ view.emptyCopy }}
          </p>
          <div v-else class="grid gap-2 max-h-48 overflow-y-auto">
            <button
              v-for="contact in view.availableContacts"
              :key="contact._id"
              type="button"
              class="flex items-center justify-between min-h-11 md:min-h-8 px-3 rounded-md border text-left hover:bg-selected"
              :disabled="isSharing"
              @click="handleShare(contact._id)"
            >
              <span class="text-base md:text-sm text-primary truncate">{{ contact.inviteeEmail }}</span>
              <Plus :size="16" class="text-secondary" />
            </button>
          </div>
        </section>

        <section class="space-y-3 border-t border-subtle pt-4">
          <div class="flex items-center justify-between gap-3">
            <div>
              <h3 class="text-sm font-medium text-secondary">Public link</h3>
              <p class="text-xs text-tertiary leading-relaxed">Anyone with the link can view this task.</p>
            </div>
            <!-- Thumb stays on isPublicEnabled until setTaskPublicLink resolves. -->
            <Switch
              :model-value="isPublicEnabled"
              :pending="isTogglingPublic"
              :label="isPublicEnabled ? 'Disable public link' : 'Enable public link'"
              @update:model-value="handleTogglePublic"
            />
          </div>

          <div v-if="isPublicEnabled && view.publicLinkUrl" class="space-y-2">
            <p class="text-xs text-tertiary break-all">{{ view.publicLinkUrl }}</p>
            <button
              type="button"
              class="flex items-center justify-center gap-2 w-full min-h-11 md:min-h-8 rounded-md border text-sm text-primary hover:bg-selected"
              @click="handleCopyLink"
            >
              <Copy :size="14" />
              Copy link
            </button>
          </div>
        </section>
      </div>
    </template>
  </RekaModal>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { Copy, Plus } from 'lucide-vue-next'
import type { Id } from '@convex/dataModel'
import {
  createTaskShareChrome,
  resolveTaskShareChromeView,
  type SharedTaskContact,
} from '@karine/task-logic/share-chrome'
import RekaModal from '@/components/atoms/RekaModal.vue'
import Switch from '@/components/atoms/Switch.vue'
import { useOutboundContacts } from '@/hooks/contacts.hooks'
import { useSetTaskPublicLink } from '@/hooks/taskPublicLink.hooks'
import { buildPublicTaskUrl } from '@/logic/publicTaskLink'
import { webSharePresent } from '@/logic/sharePresentWeb'
import {
  useShareTaskToContact,
  useTaskShareState,
  useUnshareTaskFromContact,
  useUnshareTaskFromUser,
} from '@/hooks/taskSharing.hooks'

const props = defineProps<{
  taskId: string
  isPublic?: boolean
  publicToken?: string
}>()

const isOpen = defineModel<boolean>('isOpen', { default: false })

const { acceptedContacts, contacts } = useOutboundContacts()
const { shareState } = useTaskShareState(computed(() => props.taskId))

const isSharing = ref(false)
const isUnsharing = ref(false)
const isTogglingPublic = ref(false)

const shareTaskToContact = useShareTaskToContact()
const unshareTaskFromContact = useUnshareTaskFromContact()
const unshareTaskFromUser = useUnshareTaskFromUser()
const setTaskPublicLink = useSetTaskPublicLink()

const localIsPublic = ref(props.isPublic === true)
const localPublicUrl = ref<string | null>(null)

watch(
  () => [props.isPublic, props.publicToken] as const,
  () => {
    localIsPublic.value = props.isPublic === true
    localPublicUrl.value = null
  },
)

const isPublicEnabled = computed(() => localIsPublic.value)

const chrome = computed(() =>
  createTaskShareChrome<Id<'contacts'>>({
    taskId: props.taskId,
    ports: {
      shareToContact: ({ taskId, contactId }) => shareTaskToContact(taskId, contactId),
      unshareFromContact: ({ taskId, contactId }) => unshareTaskFromContact(taskId, contactId),
      unshareFromUser: ({ taskId, userId }) => unshareTaskFromUser(taskId, userId),
      setTaskPublicLink: async ({ taskId, isPublic }) => {
        const result = await setTaskPublicLink(taskId, isPublic)
        localIsPublic.value = result.isPublic
        localPublicUrl.value = result.publicUrl
        return result
      },
    },
    present: webSharePresent,
  }),
)

const view = computed(() =>
  resolveTaskShareChromeView({
    memberships: shareState.value?.memberships ?? [],
    allContacts: contacts.value,
    acceptedContacts: acceptedContacts.value,
    localUrl:
      localPublicUrl.value ?? (localIsPublic.value && props.publicToken ? buildPublicTaskUrl(props.publicToken) : null),
    siteBaseUrl: window.location.origin,
    token: localIsPublic.value ? props.publicToken : undefined,
  }),
)

const delegateSummary = computed(() => {
  const total = shareState.value?.totalDelegateCount ?? 0
  if (total < 1) return null
  const done = shareState.value?.myDoneCount ?? 0
  return `${done}/${total} My Done`
})

const handleShare = async (contactId: Id<'contacts'>) => {
  isSharing.value = true
  try {
    await chrome.value.share(contactId)
  } finally {
    isSharing.value = false
  }
}

const handleUnshare = async (delegate: SharedTaskContact<Id<'contacts'>>) => {
  isUnsharing.value = true
  try {
    await chrome.value.unshare({ contactId: delegate.contactId, userId: delegate.userId })
  } finally {
    isUnsharing.value = false
  }
}

const handleTogglePublic = async () => {
  isTogglingPublic.value = true
  try {
    if (isPublicEnabled.value) {
      await chrome.value.disablePublicLink()
    } else {
      await chrome.value.enablePublicLink()
    }
  } finally {
    isTogglingPublic.value = false
  }
}

const handleCopyLink = () => {
  chrome.value.copyPublicLink(view.value.publicLinkUrl)
}
</script>
