<template>
  <div class="flex items-center gap-2 px-2 py-1">
    <button
      v-for="flag in flagView.flags"
      :key="flag.id"
      type="button"
      class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md active:bg-selected"
      :class="flag.selected ? 'bg-selected' : 'hover:bg-selected'"
      :aria-label="flag.label"
      @mousedown.prevent
      @click="emit('command', { command: flag.command, dismiss: flag.dismiss })"
    >
      <Flag class="h-4 w-4" :class="getPriorityTextClass(flag.priority)" />
    </button>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { planTickMenu, type TaskFields, type TickFieldCommand } from '@karine/task-logic/tick-menu'
import { getPriorityTextClass } from '@karine/task-logic/pipeline'
import { Flag } from 'lucide-vue-next'

const props = defineProps<{
  fields: TaskFields
}>()

const emit = defineEmits<{
  command: [event: { command: TickFieldCommand; dismiss: boolean }]
}>()

const flagView = computed(() => {
  const view = planTickMenu({ kind: 'priority', fields: props.fields })
  if (view.kind !== 'priority') throw new Error('expected priority menu')
  return view
})
</script>
