<template>
  <div class="pb-20">
    <Navbar />
    <div class="w-full p-4">
      <button
        type="button"
        class="flex items-center gap-2 bg-accent min-h-11 md:min-h-8 text-on-accent text-base rounded-md px-4"
        @click="isCreateModalOpen = true"
      >
        <Plus :size="16" />
        <span>Create tag</span>
      </button>
    </div>
    <div v-if="tags" class="pr-0 pl-0">
      <div v-if="tags.length === 0" class="grid justify-items-center">
        <span class="text-secondary">You have nothing here, go out and enjoy nature.</span>
      </div>
      <div v-else v-for="tag in reversedTags" :key="tag._id">
        <ListElement :tag="tag" />
      </div>
    </div>
    <CreateTagModal v-model:isOpen="isCreateModalOpen" />
  </div>
</template>

<script lang="ts" setup>
import { reverse } from 'lodash'
import { computed, ref } from 'vue'
import { Plus } from 'lucide-vue-next'

import CreateTagModal from '@/components/tags/CreateTagModal.vue'
import ListElement from '@/components/tags/ListElement.vue'
import Navbar from '@/components/tags/Navbar.vue'
import { useTags } from '@/hooks/tag.hooks'
import { TagStatus } from '@karine/types'

const { data: tags } = useTags({
  status: TagStatus.active,
})

const isCreateModalOpen = ref(false)

const reversedTags = computed(() => {
  if (!tags.value) return []
  return reverse([...tags.value])
})
</script>
