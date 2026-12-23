<template>
  <span
    class="inline-flex shrink-0 items-center rounded-full px-2 py-px font-medium leading-normal text-primary"
    :class="row ? 'text-base md:text-sm' : 'text-xs'"
    :style="{ backgroundColor: tint }"
  >
    {{ tag.title }}
  </span>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { tagTint } from '@/lib/tagTint'
import type { Tag } from '@/types/Tag'

const props = defineProps<{
  tag: Pick<Tag, 'title' | 'color'>
  /** The tag is a row's text (the Tags manager), so it takes row size, not chip size. */
  row?: boolean
}>()

const tint = computed(() => tagTint(props.tag.color))
</script>
