<template>
  <section aria-labelledby="habit-reminders-heading">
    <h2 id="habit-reminders-heading" class="text-base font-medium text-primary">Reminders</h2>
    <p v-if="plan.statusSentence" class="text-sm text-secondary">{{ plan.statusSentence }}</p>
    <ReminderRows :rows="plan.rows" @edit="edit" @remove="removeRow" @add="addBlankRow" />
  </section>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { lowerFirst } from 'lodash'
import type { HabitPhase } from '@karine/task-logic/habit'
import { habitPeriodTitle } from '@karine/task-logic/habits-chrome'
import { planHabitReminderSection } from '@karine/task-logic/reminder-chrome'
import type { Id } from '@convex/dataModel'
import ReminderRows from '@/components/tasks/ReminderRows.vue'
import { useHabitReminders } from '@/hooks/useHabitReminders'
import { useReminderRowSync } from '@/hooks/useReminderRowSync'

const props = defineProps<{
  habit: {
    _id: Id<'habits'>
    rrule: string
    timezone: string
    phase: HabitPhase
    count: number
    target: number
    periodStartMs: number
  }
}>()

const { saved, ...writes } = useHabitReminders(() => props.habit._id)
const { localRows, edit, addBlankRow, removeRow } = useReminderRowSync(writes)

const plan = computed(() =>
  planHabitReminderSection({
    saved: saved.value,
    local: localRows.value,
    phase: props.habit.phase,
    count: props.habit.count,
    target: props.habit.target,
    period: lowerFirst(
      habitPeriodTitle({
        rrule: props.habit.rrule,
        timezone: props.habit.timezone,
        startMs: props.habit.periodStartMs,
        currentStartMs: props.habit.periodStartMs,
      }),
    ),
  }),
)
</script>
