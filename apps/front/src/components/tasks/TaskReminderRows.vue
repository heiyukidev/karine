<template>
  <div
    v-for="row in rows"
    :key="row.key"
    class="border-b border-subtle py-1.5"
    :class="{ 'opacity-50': row.muted }"
    role="group"
    aria-label="Reminder"
    :data-reminder-key="row.key"
  >
    <div class="flex items-center gap-2">
      <template v-if="row.rung && !reopened.has(row.key)">
        <button
          type="button"
          class="min-h-11 md:min-h-8 flex-1 rounded-md text-left text-base md:text-sm text-secondary line-through focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          :aria-label="`Rung ${rungLabel(row)}. Edit to remind again.`"
          @click="reopen(row.key)"
        >
          {{ rungLabel(row) }}
        </button>
        <span class="text-xs text-secondary">Rang</span>
      </template>
      <template v-else>
        <input
          type="date"
          aria-label="Reminder date"
          class="field-control min-h-11 md:min-h-8 w-auto rounded-md bg-hover px-2 text-base md:text-sm text-primary outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          :value="row.dateValue"
          @change="emit('edit', row, { kind: 'date', value: ($event.target as HTMLInputElement).value })"
        />
        <input
          type="time"
          aria-label="Reminder time"
          class="field-control min-h-11 md:min-h-8 w-auto rounded-md bg-hover px-2 text-base md:text-sm tabular-nums text-primary outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          :value="row.timeValue"
          @change="emit('edit', row, { kind: 'time', value: ($event.target as HTMLInputElement).value })"
        />
        <span class="flex-1" />
        <span class="flex items-center gap-2 text-sm text-secondary">
          <Switch
            :model-value="row.untilDone"
            label="Until done"
            @update:model-value="(on: boolean) => emit('edit', row, { kind: 'untilDone', on })"
          />
          Until done
        </span>
      </template>
      <button
        type="button"
        aria-label="Remove reminder"
        class="inline-flex min-h-11 min-w-11 md:min-h-8 md:min-w-8 items-center justify-center rounded-md text-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:bg-hover"
        @click="emit('remove', row)"
      >
        <X class="h-3.5 w-3.5" />
      </button>
    </div>
    <div v-if="row.untilDone && !row.rung" class="flex items-center gap-2 pt-1">
      <span class="text-xs text-secondary">then every</span>
      <div class="flex gap-0.5">
        <button
          v-for="chip in row.chips"
          :key="chip.weekday"
          type="button"
          :aria-label="chip.label"
          :aria-pressed="chip.selected"
          class="h-8 w-8 rounded-full text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          :class="chip.selected ? 'bg-accent text-on-accent' : 'text-secondary hover:bg-hover'"
          @click="emit('edit', row, { kind: 'weekday', weekday: chip.weekday })"
        >
          {{ chip.label[0] }}
        </button>
      </div>
    </div>
    <p v-if="row.hint && row.timeValue" class="pt-1 text-xs text-danger">{{ row.hint }}</p>
  </div>
  <button
    type="button"
    class="inline-flex min-h-11 md:min-h-9 items-center text-base md:text-sm text-accent active:opacity-70"
    @click="emit('add')"
  >
    + Add reminder
  </button>
</template>

<script lang="ts" setup>
import { ref } from 'vue'
import { X } from 'lucide-vue-next'
import { DateTime } from 'luxon'
import type { TaskReminderEdit, TaskReminderRow } from '@karine/task-logic/reminder-chrome'
import Switch from '@/components/atoms/Switch.vue'

defineProps<{ rows: TaskReminderRow[] }>()

const emit = defineEmits<{
  edit: [row: TaskReminderRow, change: TaskReminderEdit]
  remove: [row: TaskReminderRow]
  add: []
}>()

// A Rung row opens its date and time when tapped, so moving it into the future can arm it again.
const reopened = ref(new Set<string>())
const reopen = (key: string) => {
  reopened.value = new Set(reopened.value).add(key)
}

const rungLabel = (row: TaskReminderRow): string => {
  const date = DateTime.fromISO(row.dateValue).toLocaleString({ weekday: 'short', day: 'numeric', month: 'short' })
  return `${date}, ${row.timeValue}`
}
</script>
