<template>
  <div
    v-for="row in rows"
    :key="row.key"
    class="border-b border-subtle py-1.5"
    role="group"
    :aria-label="row.label"
    :data-reminder-key="row.key"
  >
    <div class="flex items-center gap-3">
      <input
        type="time"
        aria-label="Reminder time"
        class="min-h-11 md:min-h-8 rounded-md bg-transparent text-base md:text-sm text-primary outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        :value="row.timeValue"
        @change="emit('edit', row, { kind: 'time', value: ($event.target as HTMLInputElement).value })"
      />
      <span class="flex items-center gap-2 text-sm text-secondary">
        <Switch
          :model-value="row.everyDay"
          label="Every day"
          @update:model-value="(on: boolean) => emit('edit', row, { kind: 'everyDay', on })"
        />
        Every day
      </span>
      <span class="flex-1" />
      <button
        type="button"
        aria-label="Remove reminder"
        class="inline-flex min-h-11 min-w-11 md:min-h-8 md:min-w-8 items-center justify-center rounded-md text-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:bg-hover"
        @click="emit('remove', row)"
      >
        <X class="h-3.5 w-3.5" />
      </button>
    </div>
    <div class="flex flex-wrap gap-1">
      <button
        v-for="chip in row.chips"
        :key="chip.weekday"
        type="button"
        :aria-pressed="chip.selected"
        class="min-h-8 min-w-10 rounded-full px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        :class="chip.selected ? 'bg-accent text-on-accent' : 'border border-subtle text-secondary hover:bg-hover'"
        @click="emit('edit', row, { kind: 'weekday', weekday: chip.weekday })"
      >
        {{ chip.label }}
      </button>
    </div>
    <p v-if="!row.canFire" class="pt-1 text-xs" :class="row.warning ? 'text-danger' : 'text-secondary'">
      {{ row.label }}
    </p>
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
import { X } from 'lucide-vue-next'
import type { ReminderEdit, ReminderRow } from '@karine/task-logic/reminder-chrome'
import Switch from '@/components/atoms/Switch.vue'

defineProps<{ rows: ReminderRow[] }>()

const emit = defineEmits<{
  edit: [row: ReminderRow, change: ReminderEdit]
  remove: [row: ReminderRow]
  add: []
}>()
</script>
