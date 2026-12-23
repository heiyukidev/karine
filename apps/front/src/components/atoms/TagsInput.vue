<script setup lang="ts">
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxRoot,
  ComboboxTrigger,
  ComboboxViewport,
  TagsInputInput,
  TagsInputItem,
  TagsInputItemDelete,
  TagsInputRoot,
} from 'reka-ui'

import CreateTagModal from '@/components/tags/CreateTagModal.vue'
import { DEFAULT_TAG_COLOR } from '@/constants/colors'
import { useCreateTag, useTags } from '@/hooks/tag.hooks'
import { useTeams } from '@/hooks/team.hooks'
import type { Tag } from '@/types/Tag'
import {
  fieldControlClass,
  fieldEmbeddedClass,
  fieldIconActionClass,
  fieldTriggerClass,
} from '@/components/forms/input-classes'
import { notify } from '@/lib/toast'
import { createTagChrome, type TagPickerSource } from '@karine/task-logic/title-tags'
import { concat, find, get, keyBy } from 'lodash'
import { ChevronDown, LucideX, Plus } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

const modelValue = defineModel<string[]>({ default: () => [] })
const isOpen = defineModel<boolean>('isOpen', {
  default: false,
})

const route = useRoute()
const { teams } = useTeams()
const { data: tags } = useTags()
const createTag = useCreateTag()
const query = ref('')
const isCreateModalOpen = ref(false)
const pendingTags = ref<TagPickerSource[]>([])

const orgId = computed(() => route.params.orgId as string)
const teamId = computed(() => {
  const fromRoute = route.params.teamId as string
  if (fromRoute) return fromRoute
  const inbox = find(teams.value, (team) => team.isDeletable === false && team.orgId === orgId.value)
  return (get(inbox, '_id') as string | undefined) || (get(inbox, 'id') as string | undefined) || ''
})

const chrome = createTagChrome({
  ports: { createTag },
  present: { alert: (title, message) => notify({ title, text: message, type: 'error' }) },
})

const catalogTags = computed(() => concat(tags.value ?? [], pendingTags.value))

const view = computed(() =>
  chrome.view({
    tags: catalogTags.value,
    query: query.value,
    tagIds: modelValue.value,
    teamId: teamId.value,
  }),
)

const selectedById = computed(() => keyBy(view.value.selectedRows, 'id'))

const chipTitle = (id: string) => get(selectedById.value, [id, 'title']) ?? ''
const chipColor = (id: string) => get(selectedById.value, [id, 'color']) ?? ''

const rememberPending = (tag: { id: string; title: string; color?: string }) => {
  pendingTags.value = concat(pendingTags.value, [
    { id: tag.id, _id: tag.id, title: tag.title, color: tag.color ?? DEFAULT_TAG_COLOR, teamId: teamId.value },
  ])
}

const handleCreateFromQuery = async () => {
  const outcome = await chrome.create({ query: query.value, teamId: teamId.value })
  if (outcome.kind !== 'created') return
  rememberPending(outcome.tag)
  modelValue.value = concat(modelValue.value, [outcome.tag.id])
  query.value = ''
  isOpen.value = false
}

const handleTagCreated = (createdTag: Pick<Tag, '_id' | 'title'> & { id?: string }) => {
  const tagId = createdTag._id || createdTag.id
  if (!tagId) return
  rememberPending({ id: tagId, title: createdTag.title })
  modelValue.value = concat(modelValue.value, [tagId])
}

watch(modelValue, () => {
  isOpen.value = false
})
</script>

<template>
  <ComboboxRoot v-model="modelValue" v-model:open="isOpen" multiple ignore-filter class="relative w-full">
    <ComboboxAnchor :class="[fieldTriggerClass, 'w-full items-center']">
      <TagsInputRoot
        v-model="modelValue"
        delimiter=""
        class="flex gap-1 items-center flex-nowrap overflow-x-auto flex-1 min-w-0"
      >
        <TagsInputItem
          v-for="tagId in modelValue"
          :key="tagId"
          :value="tagId"
          :style="{ background: chipColor(tagId) }"
          class="flex text-sm rounded-md px-1 py-0.5 text-primary items-center gap-1"
        >
          {{ chipTitle(tagId) }}
          <TagsInputItemDelete>
            <LucideX class="w-3 h-3 m-auto" />
          </TagsInputItemDelete>
        </TagsInputItem>

        <ComboboxInput v-model="query" as-child>
          <TagsInputInput
            placeholder="Tags..."
            :class="[fieldEmbeddedClass, fieldControlClass]"
            @keydown.enter.prevent
            @focus="isOpen = true"
          />
        </ComboboxInput>
      </TagsInputRoot>

      <ComboboxTrigger as-child>
        <button
          type="button"
          aria-label="Toggle tags list"
          :class="[fieldIconActionClass, 'rounded-md text-primary hover:bg-active']"
        >
          <ChevronDown class="h-4 w-4" />
        </button>
      </ComboboxTrigger>
    </ComboboxAnchor>

    <ComboboxContent class="absolute z-sticky w-full mt-1 bg-overlay overflow-hidden rounded-sm">
      <ComboboxViewport class="p-1 rounded-md border border-line">
        <ComboboxGroup v-if="view.pickerRows.length">
          <ComboboxItem
            v-for="tag in view.pickerRows"
            :key="tag.id"
            class="flex px-2 py-1 text-base text-primary rounded-md data-[highlighted]:text-primary data-[highlighted]:bg-selected"
            :value="tag.id"
          >
            <div
              :style="{ background: tag.color }"
              class="flex text-sm rounded-md px-1 py-0.5 text-primary items-center gap-1"
            >
              {{ tag.title }}
            </div>
          </ComboboxItem>
        </ComboboxGroup>
        <ComboboxEmpty class="text-base text-tertiary text-center py-2">No tags found</ComboboxEmpty>
        <div class="border-t border-line mt-1 pt-1">
          <button
            v-if="view.canCreate"
            type="button"
            class="flex w-full items-center gap-2 px-2 py-1 min-h-11 md:min-h-8 text-base text-secondary rounded-md hover:bg-selected hover:text-primary"
            @click="handleCreateFromQuery"
          >
            <Plus class="h-4 w-4" />
            <span>Create tag &quot;{{ query }}&quot;</span>
          </button>
          <button
            v-else
            type="button"
            class="flex w-full items-center gap-2 px-2 py-1 min-h-11 md:min-h-8 text-base text-secondary rounded-md hover:bg-selected hover:text-primary"
            @click="isCreateModalOpen = true"
          >
            <Plus class="h-4 w-4" />
            <span>Create tag</span>
          </button>
        </div>
      </ComboboxViewport>
    </ComboboxContent>
  </ComboboxRoot>

  <CreateTagModal v-model:isOpen="isCreateModalOpen" @created="handleTagCreated" />
</template>
