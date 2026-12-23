<script setup lang="ts">
import { notify } from '@/lib/toast'
import { find } from 'lodash'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import RekaModal from '@/components/atoms/RekaModal.vue'
import PresetColorSelector from '@/components/atoms/PresetColorSelector.vue'
import TextInput from '@/components/forms/TextInput.vue'
import { DEFAULT_TAG_COLOR } from '@/constants/colors'
import { useCreateTag } from '@/hooks/tag.hooks'
import { useTeams } from '@/hooks/team.hooks'
import type { Tag } from '@/types/Tag'

const isOpen = defineModel<boolean>('isOpen', { default: false })

const emit = defineEmits<{
  (e: 'created', tag: Pick<Tag, '_id' | 'id' | 'title'>): void
}>()

const route = useRoute()
const { teams, isPending } = useTeams()
const createTag = useCreateTag()

const orgId = computed(() => route.params.orgId as string)
const currentTeamId = computed(() => route.params.teamId as string)
// The Lists in this Org the User belongs to. A Tag lives on one of them: the route's List, else the Inbox, else
// one the User picks (a User who joined through a shared List may not be in the Org's Inbox).
const orgLists = computed(() => teams.value.filter((team) => team.orgId === orgId.value))
const inboxTeamId = computed(() => {
  const inbox = find(orgLists.value, (team) => team.isDeletable === false)
  return inbox?._id || inbox?.id || ''
})
const pickableLists = computed(() => (currentTeamId.value || inboxTeamId.value ? [] : orgLists.value))
const pickedTeamId = ref('')
const teamId = computed(
  () =>
    currentTeamId.value ||
    inboxTeamId.value ||
    (find(pickableLists.value, (team) => team._id === pickedTeamId.value) ?? pickableLists.value[0])?._id ||
    '',
)
const noListMessage = 'Join a List in this organization to create tags.'

const tagTitle = ref('')
const tagColor = ref(DEFAULT_TAG_COLOR)

watch(isOpen, (open) => {
  if (open) {
    tagTitle.value = ''
    tagColor.value = DEFAULT_TAG_COLOR
    pickedTeamId.value = pickableLists.value[0]?._id ?? ''
  }
})

const handleSubmit = async () => {
  const title = tagTitle.value.trim()
  if (!title) {
    notify({ title: 'Name is required', type: 'error' })
    return
  }
  if (!teamId.value) {
    notify({ title: 'No List for this tag', text: noListMessage, type: 'error' })
    return
  }

  try {
    const createdTag = await createTag({
      teamId: teamId.value,
      title,
      color: tagColor.value,
    })

    notify({
      title: 'Success',
      text: 'Tag created successfully',
      type: 'success',
    })

    tagTitle.value = ''
    tagColor.value = DEFAULT_TAG_COLOR
    isOpen.value = false

    emit('created', createdTag)
  } catch (error: unknown) {
    notify({
      title: 'Error',
      text: error instanceof Error ? error.message : 'Failed to create tag',
      type: 'error',
    })
  }
}
</script>

<template>
  <RekaModal v-model:isOpen="isOpen">
    <template #title>Create tag</template>
    <template #content>
      <form class="flex flex-col gap-4 mt-4" @submit.prevent="handleSubmit">
        <TextInput v-model="tagTitle" label="Tag name" placeholder="Enter tag name" maxlength="15" />
        <label v-if="pickableLists.length > 1" class="flex flex-col gap-2">
          <span class="text-base text-secondary">List</span>
          <select v-model="pickedTeamId" class="h-11 md:h-8 rounded-md bg-hover px-2 text-base md:text-sm text-primary">
            <option v-for="list in pickableLists" :key="list._id" :value="list._id">{{ list.name }}</option>
          </select>
        </label>
        <p v-if="!isPending && !teamId" role="alert" class="text-base md:text-sm leading-normal text-secondary">
          {{ noListMessage }}
        </p>
        <div>
          <div class="text-base text-secondary mb-2">Color</div>
          <PresetColorSelector v-model="tagColor" />
        </div>
        <button
          type="submit"
          class="bg-accent min-h-11 md:min-h-8 text-on-accent text-base items-center justify-center rounded-md px-4"
        >
          Create tag
        </button>
      </form>
    </template>
  </RekaModal>
</template>
