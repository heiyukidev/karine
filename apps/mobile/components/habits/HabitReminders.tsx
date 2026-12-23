import React from 'react'
import { Text, View } from 'react-native'
import { ReminderRowList, useReminderTimePicker } from '@/components/forms/reminder-row-list'
import { useHabitReminders, type HabitRemindersHabit } from '@/hooks/useHabitReminders'

export function HabitReminders({ habit }: { habit: HabitRemindersHabit }) {
  const { plan, rows } = useHabitReminders(habit)
  const picker = useReminderTimePicker()

  return (
    <View accessibilityLabel="Reminders">
      <Text className="text-base font-medium text-primary" accessibilityRole="header">
        Reminders
      </Text>
      {plan.statusSentence ? <Text className="text-sm text-secondary">{plan.statusSentence}</Text> : null}
      <ReminderRowList rows={plan.rows} sync={rows} picker={picker} />
    </View>
  )
}
