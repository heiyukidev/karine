<template>
  <div class="w-56 shrink-0 rounded-lg border bg-overlay p-2 text-primary shadow-popover">
    <div class="mb-2 flex min-h-11 md:min-h-8 items-center gap-2 rounded-md border px-2">
      <Search class="h-4 w-4 text-secondary" />
      <input
        v-model="query"
        class="field-control h-11 md:h-8 w-full bg-transparent text-base md:text-sm outline-none placeholder:text-tertiary"
        placeholder="Search"
      />
    </div>
    <button
      v-for="row in listView.rows"
      :key="row.id"
      type="button"
      class="flex min-h-11 md:min-h-8 w-full items-center gap-2 rounded-sm px-2 text-base md:text-sm hover:bg-selected active:bg-selected"
      :class="row.selected ? 'text-accent' : ''"
      @mousedown.prevent
      @click="emit('command', { command: row.command, dismiss: row.dismiss })"
    >
      <List class="h-4 w-4" />
      <span class="min-w-0 flex-1 truncate text-left">{{ row.label }}</span>
      <Check v-if="row.selected" class="h-4 w-4" />
    </button>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue'
import { planTickMenu, type TaskFields, type TickFieldCommand, type TickListRef } from '@karine/task-logic/tick-menu'
import { Check, List, Search } from 'lucide-vue-next'

const props = defineProps<{
  fields: TaskFields
  lists: readonly TickListRef[]
  pickDismisses: boolean
}>()

const emit = defineEmits<{
  command: [event: { command: TickFieldCommand; dismiss: boolean }]
}>()

const query = ref('')

const listView = computed(() => {
  const view = planTickMenu({
    kind: 'lists',
    query: query.value,
    fields: props.fields,
    lists: props.lists,
    pickDismisses: props.pickDismisses,
  })
  if (view.kind !== 'lists') throw new Error('expected list menu')
  return view
})
</script>
