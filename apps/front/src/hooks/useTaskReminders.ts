import { computed, toValue, type MaybeRef } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { getUserTimezone } from '@karine/datetime'
import type { SavedTaskReminder, TaskReminderSchedule } from '@karine/task-logic/reminder-chrome'
import { occurrenceWriteArgs } from '@karine/types/series'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'

export function useTaskReminders(taskId: MaybeRef<string | undefined>, enabled: MaybeRef<boolean>) {
  const baseTaskId = computed(() => occurrenceWriteArgs(toValue(taskId) ?? '').baseTaskId)
  const { data } = useReactiveConvexQuery(
    api.reminders.listForTask,
    computed(() => ({ taskId: baseTaskId.value })),
    { enabled: computed(() => toValue(enabled) && baseTaskId.value !== '') },
  )
  const saved = computed((): SavedTaskReminder[] => data.value ?? [])

  const { mutate: createMutation } = useConvexMutation(api.reminders.createForTask)
  const { mutate: updateMutation } = useConvexMutation(api.reminders.updateForTask)
  const { mutate: removeMutation } = useConvexMutation(api.reminders.remove)

  const create = async (schedule: TaskReminderSchedule): Promise<string> =>
    await createMutation({ taskId: baseTaskId.value, ...schedule, timezone: getUserTimezone() })

  const update = async (reminderId: string, schedule: TaskReminderSchedule): Promise<void> => {
    await updateMutation({ reminderId: reminderId as Id<'reminders'>, ...schedule, timezone: getUserTimezone() })
  }

  const remove = async (reminderId: string): Promise<void> => {
    await removeMutation({ reminderId: reminderId as Id<'reminders'> })
  }

  return { saved, create, update, remove }
}
