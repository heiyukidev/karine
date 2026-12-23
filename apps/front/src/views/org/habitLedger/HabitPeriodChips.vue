<template>
  <span class="flex min-w-0 flex-1 flex-wrap gap-1 py-1">
    <span v-if="entries.length === 0" class="text-sm text-tertiary">–</span>
    <span
      v-for="entry in entries"
      :key="`${entry.kind}:${entry.id}`"
      :data-entry="entry.kind"
      :title="`${entry.what} · ${entry.when} · ${entry.standing}`"
      class="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-sm px-2 text-xs tabular-nums"
      :class="chipClass(entry)"
    >
      <template v-if="entry.kind === 'link'">
        <Link2 class="h-3 w-3 text-tertiary" aria-hidden="true" />
        <span>{{ entry.what }}</span>
        <button
          type="button"
          role="switch"
          :aria-checked="entry.counting"
          class="rounded-sm px-1 text-accent hover:bg-hover disabled:opacity-50"
          :disabled="disabled"
          @click="emit('setCounting', { linkId: entry.id, counting: !entry.counting })"
        >
          {{ entry.standing }}
        </button>
        <button
          type="button"
          :aria-label="`Unlink ${entry.what}`"
          class="-mr-1 flex h-5 w-5 items-center justify-center rounded-sm text-tertiary hover:bg-hover hover:text-primary disabled:opacity-50"
          :disabled="disabled"
          @click="emit('unlink', { linkId: entry.id })"
        >
          <X class="h-3 w-3" aria-hidden="true" />
        </button>
      </template>
      <template v-else>
        <span>{{ checkText(entry) }}</span>
        <button
          v-if="entry.counts"
          type="button"
          :aria-label="`Undo ${entry.what} ${entry.when}`"
          class="-mr-1 flex h-5 w-5 items-center justify-center rounded-sm text-tertiary hover:bg-hover hover:text-primary disabled:opacity-50"
          :disabled="disabled"
          @click="emit('undo', { habitId: entry.habitId, checkId: entry.id })"
        >
          <X class="h-3 w-3" aria-hidden="true" />
        </button>
      </template>
    </span>
  </span>
</template>

<script lang="ts" setup>
import { DateTime } from 'luxon'
import { Link2, X } from 'lucide-vue-next'
import type { HabitThreadEntry } from '@karine/task-logic/habits-chrome'

const props = defineProps<{ entries: HabitThreadEntry[]; timezone: string; daily: boolean; disabled?: boolean }>()

const emit = defineEmits<{
  setCounting: [{ linkId: string; counting: boolean }]
  unlink: [{ linkId: string }]
  undo: [{ habitId: string; checkId: string }]
}>()

const checkText = (entry: Extract<HabitThreadEntry, { kind: 'check' }>) => {
  const time = DateTime.fromMillis(entry.at, { zone: props.timezone }).toFormat(props.daily ? 'HH:mm' : 'ccc HH:mm')
  return entry.what === 'Done' ? time : `${entry.what} · ${time}`
}

const chipClass = (entry: HabitThreadEntry) => {
  if (entry.kind === 'link') return entry.counting ? 'bg-hover text-primary' : 'bg-hover text-secondary'
  return entry.counts ? 'bg-hover text-primary' : 'border border-subtle text-tertiary line-through'
}
</script>
