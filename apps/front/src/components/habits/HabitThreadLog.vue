<template>
  <ol class="border-l border-subtle pl-4">
    <li v-for="entry in entries" :key="`${entry.kind}:${entry.id}`" class="relative py-2" :data-entry="entry.kind">
      <span
        class="absolute -left-[1.3rem] top-4 h-2 w-2 rounded-full"
        :class="isLive(entry) ? 'bg-accent' : 'bg-hover'"
        aria-hidden="true"
      />
      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div class="min-w-0">
          <p class="text-base md:text-sm" :class="isLive(entry) ? 'text-primary' : 'text-tertiary'">
            {{ entry.what }}
          </p>
          <p class="text-sm md:text-xs text-secondary tabular-nums">{{ entry.when }} · {{ entry.standing }}</p>
        </div>
        <div class="flex shrink-0 gap-1">
          <template v-if="entry.kind === 'link'">
            <button
              type="button"
              role="switch"
              :aria-checked="entry.counting"
              class="min-h-11 md:min-h-8 rounded-md px-2 text-sm text-accent active:bg-hover disabled:opacity-50"
              :disabled="disabled"
              @click="emit('setCounting', { linkId: entry.id, counting: !entry.counting })"
            >
              {{ entry.counting ? 'Stop counting' : 'Count' }}
            </button>
            <button
              type="button"
              class="min-h-11 md:min-h-8 rounded-md px-2 text-sm text-danger active:bg-hover disabled:opacity-50"
              :disabled="disabled"
              @click="emit('unlink', { linkId: entry.id })"
            >
              Unlink
            </button>
          </template>
          <button
            v-else-if="entry.counts"
            type="button"
            class="min-h-11 md:min-h-8 rounded-md px-2 text-sm text-primary active:bg-hover disabled:opacity-50"
            :disabled="disabled"
            @click="emit('undo', { habitId: entry.habitId, checkId: entry.id })"
          >
            Undo
          </button>
        </div>
      </div>
    </li>
  </ol>
</template>

<script lang="ts" setup>
import type { HabitThreadEntry } from '@karine/task-logic/habits-chrome'

defineProps<{ entries: HabitThreadEntry[]; disabled?: boolean }>()

const emit = defineEmits<{
  setCounting: [{ linkId: string; counting: boolean }]
  unlink: [{ linkId: string }]
  undo: [{ habitId: string; checkId: string }]
}>()

const isLive = (entry: HabitThreadEntry) => (entry.kind === 'link' ? entry.counting : entry.counts)
</script>
