<template>
  <div
    :class="`cursor-pointer border-subtle flex gap-x-3 min-h-11 md:min-h-8 pl-4 py-2 items-center ${
      tagId === tag._id ? 'bg-accent-subtle text-accent' : 'hover:bg-hover border-b pl-5'
    }`"
    :key="`tag-${tag._id}`"
    @click="editTag(tag._id)"
  >
    <TagComponent :tag="tag" />
  </div>
</template>

<script lang="ts" setup>
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { Tag } from '@/types/Tag'
import TagComponent from './TagComponent.vue'

defineProps<{
  tag: Tag
}>()

const route = useRoute()
const router = useRouter()
const { teamId, orgId } = route.params

const tagId = ref<string>('')

watch(
  () => route.params.tagId,
  () => {
    tagId.value = route.params.tagId as string
  },
  { deep: true, immediate: true },
)

const editTag = async (id: string) => {
  router.push({
    name: 'edit-tag',
    params: {
      orgId,
      teamId,
      tagId: id,
    },
  })
}
</script>

<style lang="scss" scoped>
.priority {
  @apply text-sm;
  @apply px-2;
  @apply m-0.5;
  @apply py-1;
  @apply rounded-lg;
}

.element {
  @apply m-2;
  @apply mx-4;
  @apply rounded-lg;
  @apply bg-app;
  @apply cursor-pointer;
}

.selected {
  @apply bg-accent-subtle;
}

.hover\:hovered:hover {
  @apply bg-active;
}

.far.checkbox:before {
  content: '\f0c8';
}

.far.checked:before {
  content: '\f14a';
  font-weight: 900;
}

.far.checkbox:hover:before {
  content: '\f14a';
  font-weight: 900;
}

.far.checked:hover:before {
  content: '\f0c8';
  font-weight: 500;
  font-weight: 900;
}
</style>
