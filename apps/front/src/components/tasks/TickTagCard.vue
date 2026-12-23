<template>
  <div class="flex max-h-96 w-64 shrink-0 flex-col rounded-lg border bg-overlay p-2 text-primary shadow-popover">
    <div class="mb-2 flex min-h-11 md:min-h-8 items-center gap-2 rounded-md border px-2">
      <Search class="h-4 w-4 text-secondary" />
      <input
        v-model="query"
        class="field-control h-11 md:h-8 w-full bg-transparent text-base md:text-sm outline-none placeholder:text-tertiary"
        placeholder="Type in a tag"
      />
    </div>
    <div role="group" aria-label="Tags" class="min-h-0 flex-1 overflow-y-auto">
      <button
        v-for="row in tagView.rows"
        :key="row.id"
        type="button"
        class="flex min-h-11 md:min-h-8 w-full items-center gap-2 rounded-sm px-2 text-base md:text-sm hover:bg-selected active:bg-selected"
        :class="row.selected ? 'bg-selected' : ''"
        @mousedown.prevent
        @click="emit('command', { command: row.command, dismiss: row.dismiss })"
      >
        <Tag class="h-4 w-4 text-secondary" />
        {{ row.label }}
      </button>
    </div>
    <div class="mt-2 flex gap-2">
      <button
        type="button"
        class="h-11 md:h-8 flex-1 rounded-md border text-sm active:bg-selected"
        @mousedown.prevent
        @click="emit('close')"
      >
        Cancel
      </button>
      <button
        type="button"
        class="h-11 md:h-8 flex-1 rounded-md bg-accent text-sm font-medium text-on-accent hover:bg-accent-hover"
        @mousedown.prevent
        @click="emit('close')"
      >
        OK
      </button>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue'
import {
  planTickMenu,
  type TaskFields,
  type TickFieldCommand,
  type TickTagRef,
  type TickTagSurface,
} from '@karine/task-logic/tick-menu'
import { Search, Tag } from 'lucide-vue-next'

const props = defineProps<{
  fields: TaskFields
  tags: readonly TickTagRef[]
  surface: TickTagSurface
}>()

const emit = defineEmits<{
  command: [event: { command: TickFieldCommand; dismiss: boolean }]
  close: []
}>()

const query = ref('')

const tagView = computed(() => {
  const view = planTickMenu({
    kind: 'tags',
    query: query.value,
    surface: props.surface,
    fields: props.fields,
    tags: props.tags,
  })
  if (view.kind !== 'tags') throw new Error('expected tag menu')
  return view
})
</script>
