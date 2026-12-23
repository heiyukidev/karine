<template>
  <section class="px-4 py-2" aria-labelledby="task-reminders-heading">
    <div
      v-if="plan.showCutoverBanner"
      class="mb-2 flex items-center gap-2 rounded-lg bg-hover py-1 pl-3 pr-1 text-sm text-secondary"
    >
      <Bell class="h-4 w-4 shrink-0" />
      <span class="min-w-0 flex-1">{{ REMINDER_CUTOVER_BANNER_COPY }}</span>
      <button
        type="button"
        class="min-h-11 md:min-h-8 shrink-0 rounded-md px-2 font-semibold text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:bg-active"
        @click="runNotify"
      >
        Notify
      </button>
      <button
        type="button"
        aria-label="Dismiss"
        class="inline-flex min-h-11 min-w-11 md:min-h-8 md:min-w-8 shrink-0 items-center justify-center rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:bg-active"
        @click="dismissBanner"
      >
        <X class="h-3.5 w-3.5" />
      </button>
    </div>
    <div class="flex items-center justify-between">
      <h3 id="task-reminders-heading" class="text-sm font-semibold text-secondary">Reminders</h3>
      <button
        type="button"
        class="inline-flex min-h-11 md:min-h-8 items-center gap-1.5 rounded-md px-2 text-sm text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:bg-hover"
        @click="runNotify"
      >
        <Bell class="h-3.5 w-3.5" />
        Notify
      </button>
    </div>
    <p v-if="plan.statusSentence" class="text-xs text-secondary">{{ plan.statusSentence }}</p>
    <TaskReminderRows :rows="plan.rows" @edit="edit" @remove="remove" @add="addBlankRow" />
  </section>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue'
import { useNow } from '@vueuse/core'
import { Bell, X } from 'lucide-vue-next'
import { getUserTimezone } from '@karine/datetime'
import {
  REMINDER_CUTOVER_BANNER_COPY,
  editTaskReminderRow,
  newTaskReminderDraft,
  planTaskReminderSection,
  planTaskReminderWrite,
  taskReminderDraftAt,
  type TaskReminderEdit,
  type TaskReminderRowState,
  type TaskReminderSchedule,
} from '@karine/task-logic/reminder-chrome'
import TaskReminderRows from '@/components/tasks/TaskReminderRows.vue'
import { useReminderRowSync, type ReminderRowKind } from '@/hooks/useReminderRowSync'
import { useTaskReminders } from '@/hooks/useTaskReminders'

const props = defineProps<{
  taskId: string | undefined
  dueTimeMs: number | null
  isComplete: boolean
}>()

const BANNER_DISMISSED_KEY = 'karine.reminderCutoverBanner.dismissed'

const readBannerDismissed = (): boolean => {
  try {
    return window.localStorage.getItem(BANNER_DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

const { saved, ...writes } = useTaskReminders(
  computed(() => props.taskId),
  computed(() => Boolean(props.taskId)),
)
// Rung follows the clock, so a one-shot strikes through while the Task is open.
const now = useNow({ interval: 30_000 })
const timezone = getUserTimezone()

const taskRowKind: ReminderRowKind<TaskReminderRowState, TaskReminderEdit, TaskReminderSchedule> = {
  plan: (row) => {
    const write = planTaskReminderWrite(row, timezone)
    if (write.kind === 'hold') return write
    return write.kind === 'create'
      ? { kind: 'create', payload: write.schedule }
      : { kind: 'update', reminderId: write.reminderId, payload: write.schedule }
  },
  edit: editTaskReminderRow,
  draft: (key) => newTaskReminderDraft(key, Date.now(), timezone),
}

const { localRows, syncRow, edit, addBlankRow, removeRow } = useReminderRowSync(writes, taskRowKind)
const bannerDismissed = ref(readBannerDismissed())

const plan = computed(() =>
  planTaskReminderSection({
    saved: saved.value,
    local: localRows.value,
    isComplete: props.isComplete,
    dueTimeMs: props.dueTimeMs,
    timezone,
    nowMs: now.value.getTime(),
    bannerDismissed: bannerDismissed.value,
  }),
)

const remove = (row: TaskReminderRowState) => {
  void removeRow(row)
}

const runNotify = () => {
  const action = plan.value.notify
  if (action.kind === 'add') void syncRow(taskReminderDraftAt(crypto.randomUUID(), action.at, timezone))
  if (action.kind === 'blank') addBlankRow()
}

const dismissBanner = () => {
  bannerDismissed.value = true
  try {
    window.localStorage.setItem(BANNER_DISMISSED_KEY, '1')
  } catch {
    return
  }
}
</script>
