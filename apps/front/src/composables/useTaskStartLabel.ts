import { computed } from 'vue'
import { useNow } from '@vueuse/core'
import { getUserTimezone } from '@karine/datetime'
import { computeDateContext, formatTaskListDue, isOverdue } from '@karine/task-logic/pipeline'

type TaskDateInfo = Parameters<typeof formatTaskListDue>[0]

/** A list row's start ("Today", "Tomorrow 15:00", a day), and whether it is Late, as the task list shows them. */
export function useTaskStartLabel() {
  // A ticking clock, so a list left open past midnight moves its Tasks to Late.
  const now = useNow({ interval: 60_000 })
  const dateContext = computed(() => computeDateContext({ nowMs: now.value.getTime(), timezone: getUserTimezone() }))
  return {
    startLabel: (task: TaskDateInfo) => formatTaskListDue(task, dateContext.value),
    isLate: (task: TaskDateInfo) => isOverdue(task, dateContext.value),
  }
}
