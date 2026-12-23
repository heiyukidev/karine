import { colors } from '@/lib/design-tokens'
import { useTaskReminders } from '@/hooks/useTaskReminders'
import { REMINDER_CUTOVER_BANNER_COPY } from '@karine/task-logic/reminder-chrome'
import { Bell, X } from 'lucide-react-native'
import React from 'react'
import { Pressable, Text as RNText, View } from 'react-native'
import { TaskReminderRowList, useTaskReminderPicker } from './task-reminder-rows'

export function TaskEditReminders({
  taskId,
  dueTimeMs,
  isComplete,
}: {
  taskId: string
  dueTimeMs: number | null
  isComplete: boolean
}) {
  const { plan, rows, dismissBanner } = useTaskReminders({ taskId, dueTimeMs, isComplete })
  const picker = useTaskReminderPicker()

  const runNotify = () => {
    const blankKey = rows.notify(plan.notify)
    if (blankKey) picker.open(blankKey, 'time')
  }

  return (
    <View className="py-2" accessibilityLabel="Reminders">
      {plan.showCutoverBanner ? (
        <View className="mb-2 flex-row items-center gap-2 rounded-lg bg-card pl-3">
          <Bell size={16} color={colors.textSecondary} />
          <RNText className="flex-1 text-sm text-secondary">{REMINDER_CUTOVER_BANNER_COPY}</RNText>
          <Pressable
            onPress={runNotify}
            className="min-h-11 justify-center px-2"
            accessibilityRole="button"
            accessibilityLabel="Notify"
          >
            <RNText className="text-sm font-semibold text-accent-text">Notify</RNText>
          </Pressable>
          <Pressable
            onPress={dismissBanner}
            className="min-h-11 min-w-11 items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
          >
            <X size={14} color={colors.textSecondary} />
          </Pressable>
        </View>
      ) : null}
      <View className="flex-row items-center justify-between">
        <RNText className="text-sm font-semibold text-secondary" accessibilityRole="header">
          Reminders
        </RNText>
        <Pressable
          onPress={runNotify}
          className="min-h-11 flex-row items-center gap-1.5 px-2"
          accessibilityRole="button"
          accessibilityLabel="Notify"
        >
          <Bell size={14} color={colors.accentText} />
          <RNText className="text-sm text-accent-text">Notify</RNText>
        </Pressable>
      </View>
      {plan.statusSentence ? <RNText className="text-xs text-secondary">{plan.statusSentence}</RNText> : null}
      <TaskReminderRowList rows={plan.rows} sync={rows} picker={picker} />
    </View>
  )
}
