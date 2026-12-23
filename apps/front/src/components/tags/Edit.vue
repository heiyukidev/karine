<template>
  <div v-if="tag && tag._id.length > 0" class="flex flex-row border-b border-subtle" style="height: 57px">
    <ButtonIcon
      ariaLabel="Close tag editor"
      :icon="ArrowLeft"
      iconButtonClass="w-12 h-full rounded-none text-tertiary border-r border-subtle"
      @click="closeEditTagForm"
    />
    <ButtonIcon
      v-if="tag.status === TagStatus.active"
      ariaLabel="Archive tag"
      :icon="Archive"
      iconButtonClass="w-12 h-full rounded-none text-warning border-r border-subtle"
      @click="archiveTag"
    />
    <ButtonIcon
      v-if="tag.status === TagStatus.archived"
      ariaLabel="Delete tag"
      :icon="Trash2"
      iconButtonClass="w-12 h-full rounded-none text-tertiary border-r border-subtle"
      @click="deleteTag"
    />
  </div>
  <div class="p-4 pt-0">
    <div class="p-4 pb-0 pl-0">
      <div class="flex-grow-0 p-2">Title</div>
      <TextInput v-model="tag.title" @change="save" class="ml-0" maxlength="15" />
    </div>
    <div class="p-4 pb-0 pl-0">
      <div class="flex-grow-0 p-2 text-base">Color</div>
      <div class="p-2">
        <PresetColorSelector :modelValue="tag.color" @update:modelValue="selectColor" />
      </div>
    </div>
  </div>
  <div v-if="tag.createdAt" class="p-4 border-t border-subtle footer text-base text-tertiary">
    Created at: {{ formatAuditTimestamp(tag.createdAt) }}
  </div>
</template>

<script lang="ts" setup>
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { notify } from '@/lib/toast'

import TextInput from '@/components/forms/TextInput.vue'
import { Archive, ArrowLeft, Trash2 } from 'lucide-vue-next'
import ButtonIcon from '@/components/atoms/ButtonIcon.vue'
import PresetColorSelector from '@/components/atoms/PresetColorSelector.vue'
import { useArchiveTag, useDeleteTag, useGetTag, useUpdateTag } from '@/hooks/tag.hooks'
import { getEmptyTag } from '@/logic/empty'
import { DateTime } from 'luxon'
import { getUserTimezone } from '@karine/datetime'
import type { Tag } from '@/types/Tag'
import { TagStatus } from '@karine/types'

const updateTag = useUpdateTag()
const route = useRoute()
const router = useRouter()

// The Tag comes from the URL, and closing goes back to the Tags page.
const { teamId, orgId } = route.params as {
  teamId: string
  orgId: string
}
const tagId = route.params.tagId as string

const { data: tagData } = useGetTag(tagId as string)

const selectColor = (color: string) => {
  tag.value.color = color
  save()
}

const tag = ref<Tag>(getEmptyTag())
const shouldShowTagEditForm = ref(false)

// Created-at audit stamp — not Due scheduling; chrome formats with an explicit zone.
const formatAuditTimestamp = (ms: number | undefined) =>
  ms == null ? '' : DateTime.fromMillis(ms, { zone: getUserTimezone() }).toFormat('dd/MM/yyyy HH:mm')

// Update local tag reference when tagData changes
watch(tagData, () => {
  if (tagData.value) {
    tag.value = { ...tagData.value }
  }
})

const shouldLoadTag = () => typeof tagId === 'string'

const closeEditTagForm = async () => {
  shouldShowTagEditForm.value = false
  router.push({
    name: 'tags',
    params: {
      orgId,
      teamId,
    },
  })

  tag.value = getEmptyTag()
}

const save = async () => {
  if (typeof tagId === 'string' && tag.value) {
    await updateTag(tagId, {
      ...tag.value,
    })
  }
}

const showEditTagSidebar = async () => {
  shouldShowTagEditForm.value = true
}

if (shouldLoadTag()) {
  showEditTagSidebar()
}

const archiveTagMutation = useArchiveTag()
const archiveTag = async () => {
  await archiveTagMutation(tagId)
  notify({
    title: 'Success',
    text: 'Tag archived successfully',
    type: 'success',
  })
  closeEditTagForm()
}

const deleteTagMutation = useDeleteTag()
const deleteTag = async () => {
  await deleteTagMutation(tagId)
  notify({
    title: 'Success',
    text: 'Tag deleted successfully',
    type: 'success',
  })
  closeEditTagForm()
}
</script>
