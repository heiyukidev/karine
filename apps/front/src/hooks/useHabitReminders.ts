import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { getUserTimezone } from '@karine/datetime'
import type { ReminderCadence } from '@karine/task-logic/reminder'
import type { SavedReminder } from '@karine/task-logic/reminder-chrome'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'

export function useHabitReminders(habitId: MaybeRefOrGetter<Id<'habits'>>) {
  const { data } = useReactiveConvexQuery(
    api.reminders.listForHabit,
    computed(() => ({ habitId: toValue(habitId) })),
  )
  const saved = computed((): SavedReminder[] => data.value ?? [])

  const { mutate: createMutation } = useConvexMutation(api.reminders.createForHabit)
  const { mutate: updateMutation } = useConvexMutation(api.reminders.update)
  const { mutate: removeMutation } = useConvexMutation(api.reminders.remove)

  const create = async (cadence: ReminderCadence): Promise<string> =>
    createMutation({ habitId: toValue(habitId), ...cadence, timezone: getUserTimezone() })

  const update = async (reminderId: string, cadence: ReminderCadence): Promise<void> => {
    await updateMutation({ reminderId: reminderId as Id<'reminders'>, ...cadence, timezone: getUserTimezone() })
  }

  const remove = async (reminderId: string): Promise<void> => {
    await removeMutation({ reminderId: reminderId as Id<'reminders'> })
  }

  return { saved, create, update, remove }
}
