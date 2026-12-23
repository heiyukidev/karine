<template>
  <RekaModal v-model:isOpen="isOpen">
    <template #title>Share list</template>
    <template #description>
      <span>Share "{{ listName }}" with contacts or via a public link.</span>
    </template>
    <template #content>
      <div class="mt-4 space-y-5 min-w-[min(100vw-2rem,24rem)]">
        <section v-if="view.sharedContacts.length > 0" class="space-y-2">
          <h3 class="text-sm font-medium text-secondary">Shared with</h3>
          <div
            v-for="shared in view.sharedContacts"
            :key="shared.grantId"
            class="flex items-center justify-between gap-3 py-2 border-b border-subtle last:border-0"
          >
            <p class="text-base text-primary truncate">{{ shared.label }}</p>
            <button
              type="button"
              class="min-h-11 px-3 py-2 rounded-md text-sm text-danger hover:bg-danger/10"
              :disabled="isUnsharing"
              @click="handleUnshare(shared)"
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
              <p class="text-xs text-tertiary leading-relaxed">Anyone with the link can view this list.</p>
            </div>
            <!-- Thumb stays on isPublicEnabled until setListPublicLink resolves. -->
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

        <section v-if="historyRows.length > 0" class="space-y-2 border-t border-subtle pt-4">
          <h3 class="text-sm font-medium text-secondary">History</h3>
          <div class="max-h-36 overflow-y-auto space-y-2">
            <p v-for="row in historyRows" :key="row._id" class="text-sm text-secondary">
              {{ formatHistoryRow(row) }}
            </p>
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
  createListShareChrome,
  resolveListShareChromeView,
  type SharedListContact,
} from '@karine/task-logic/share-chrome'
import RekaModal from '@/components/atoms/RekaModal.vue'
import Switch from '@/components/atoms/Switch.vue'
import { useOutboundContacts } from '@/hooks/contacts.hooks'
import { useSetListPublicLink } from '@/hooks/listPublicLink.hooks'
import { webSharePresent } from '@/logic/sharePresentWeb'
import {
  useListShareHistory,
  useListShareState,
  useShareListToContact,
  useUnshareListFromContact,
  useUnshareListFromUser,
} from '@/hooks/listSharing.hooks'

const props = defineProps<{
  teamId: string
  listName: string
}>()

const isOpen = defineModel<boolean>('isOpen', { default: false })

const { acceptedContacts, contacts } = useOutboundContacts()
const { shareState } = useListShareState(computed(() => props.teamId))
const { history } = useListShareHistory(computed(() => (isOpen.value ? props.teamId : undefined)))

const isSharing = ref(false)
const isUnsharing = ref(false)
const isTogglingPublic = ref(false)

const shareListToContact = useShareListToContact()
const unshareListFromContact = useUnshareListFromContact()
const unshareListFromUser = useUnshareListFromUser()
const setListPublicLink = useSetListPublicLink()

const localIsPublic = ref(false)
const localPublicUrl = ref<string | null>(null)

watch(
  () => shareState.value,
  (state) => {
    if (!state) return
    localIsPublic.value = state.isPublic === true
    localPublicUrl.value = state.publicUrl
  },
  { immediate: true },
)

const isPublicEnabled = computed(() => localIsPublic.value)

const chrome = computed(() =>
  createListShareChrome<Id<'contacts'>>({
    teamId: props.teamId,
    ports: {
      shareListToContact: ({ teamId, contactId }) => shareListToContact(teamId, contactId),
      unshareListFromContact: ({ teamId, contactId }) => unshareListFromContact(teamId, contactId),
      unshareListFromUser: ({ teamId, userId }) => unshareListFromUser(teamId, userId),
      setListPublicLink: async ({ teamId, isPublic }) => {
        const result = await setListPublicLink(teamId, isPublic)
        localIsPublic.value = result.isPublic
        localPublicUrl.value = result.publicUrl
        return result
      },
    },
    present: webSharePresent,
  }),
)

const view = computed(() =>
  resolveListShareChromeView({
    grants: shareState.value?.grants ?? [],
    allContacts: contacts.value,
    acceptedContacts: acceptedContacts.value,
    localUrl: localPublicUrl.value,
    shareStateUrl: shareState.value?.publicUrl ?? null,
  }),
)

const historyRows = computed(() => history.value ?? [])

const formatHistoryRow = (row: {
  eventType: string
  createdAt: number
  metadata?: Record<string, string | number | boolean | null>
}) => {
  const when = new Date(row.createdAt).toLocaleString()
  const action = row.eventType === 'share' ? 'Shared' : 'Unshared'
  return `${action} · ${when}`
}

const handleShare = async (contactId: Id<'contacts'>) => {
  isSharing.value = true
  try {
    await chrome.value.share(contactId)
  } finally {
    isSharing.value = false
  }
}

const handleUnshare = async (shared: SharedListContact<Id<'contacts'>>) => {
  isUnsharing.value = true
  try {
    await chrome.value.unshare({ contactId: shared.contactId, userId: shared.userId })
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
