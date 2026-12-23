<template>
  <section v-if="visible" class="px-4 py-2" aria-labelledby="task-habit-thread-heading">
    <h3 id="task-habit-thread-heading" class="text-sm font-semibold text-secondary">Habits</h3>
    <HabitThreadLog
      v-if="entries.length > 0"
      class="mt-1"
      :entries="entries"
      :disabled="isPending"
      @set-counting="setCounting"
      @unlink="unlink"
      @undo="undoCheck"
    />
    <label v-if="linkable.length > 0" class="mt-1 block">
      <span class="sr-only">Link a habit</span>
      <select
        name="link-habit"
        class="min-h-11 md:min-h-8 rounded-md bg-transparent px-2 text-sm text-accent active:bg-hover disabled:opacity-50"
        :disabled="isPending"
        :value="''"
        @change="pickHabit"
      >
        <option value="" disabled>+ Link a habit</option>
        <option v-for="habit in linkable" :key="habit._id" :value="habit._id">{{ habit.title }}</option>
      </select>
    </label>
  </section>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { map } from 'lodash'
import { getUserTimezone } from '@karine/datetime'
import { habitsToLink, habitThreadEntries } from '@karine/task-logic/habits-chrome'
import HabitThreadLog from '@/components/habits/HabitThreadLog.vue'
import { useHabitLinkWrites, useTaskHabitThread } from '@/hooks/useHabitLinks'

const props = defineProps<{ taskId: string | undefined }>()

const route = useRoute()
const { links, checks, habits } = useTaskHabitThread(
  () => props.taskId,
  () => route.params.orgId as string,
)
const { link, setCounting, unlink, undoCheck, isPending } = useHabitLinkWrites()

const entries = computed(() =>
  habitThreadEntries({
    host: 'task',
    timezone: getUserTimezone(),
    links: map(links.value, (row) => ({
      _id: row._id,
      linkedAt: row.linkedAt,
      counting: row.counting,
      title: row.habitTitle,
    })),
    checks: map(checks.value, (row) => ({ ...row, source: { kind: 'taskComplete' }, title: row.habitTitle })),
  }),
)

const linkable = computed(() => habitsToLink(habits.value, map(links.value, 'habitId')))

// Someone with no Habits and no thread has nothing to read or do here.
const visible = computed(() => entries.value.length > 0 || linkable.value.length > 0)

const pickHabit = (event: Event) => {
  const select = event.target as HTMLSelectElement
  const habitId = select.value
  select.value = ''
  if (!props.taskId || !habitId) return
  void link({ taskId: props.taskId, habitId })
}
</script>
