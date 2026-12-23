<template>
  <nav class="flex flex-row border-b border-subtle pr-4" style="height: 57px">
    <!-- status -->
    <button
      v-for="status in TABS"
      :key="status"
      type="button"
      :class="`tag-status min-h-11 md:min-h-8 text-tertiary px-4 py-2 hover:text-accent focus:outline-none ${
        status === currentStatus ? 'active' : ''
      }`"
      @click="(e) => setStatus(e, status)"
    >
      <span v-if="status === TagStatus.active">
        <ListChecks :size="16" :stroke-width="1.75" class="mr-2 inline-block" />
        <span> Active </span>
      </span>
      <span v-if="status === TagStatus.archived">
        <Archive :size="16" :stroke-width="1.75" class="mr-2 inline-block" />
        <span> Archived </span>
      </span>
    </button>
  </nav>
</template>

<script lang="ts" setup>
import { ref } from 'vue'
import { Archive, ListChecks } from 'lucide-vue-next'

import { TagStatus } from '@karine/types'

// Deleted tags have no tab: the list shows Active and Archived ones.
const TABS = [TagStatus.active, TagStatus.archived] as const

const currentStatus = ref<TagStatus>(TagStatus.active)

const setStatus = (_: MouseEvent, status: TagStatus) => {
  currentStatus.value = status
}
</script>

<style lang="scss" scoped>
.active {
  @apply text-accent;
  @apply border-b-2;
  @apply font-medium;
  @apply border-accent;
}

.tag-status::first-letter {
  text-transform: capitalize;
}
</style>
