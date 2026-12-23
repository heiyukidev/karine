import { RecurrenceInput } from '@/components/forms/RecurrenceInput'
import { useTaskForm } from '@/hooks/useTaskForm'
import DateTimePicker from '@react-native-community/datetimepicker'
import React from 'react'
import { Platform, Pressable, ScrollView, Text as RNText, View } from 'react-native'

import { styles } from './styles'

export type DueDateFormApi = {
  form: ReturnType<typeof useTaskForm>['form']
  setHasDueDate: (v: boolean) => void
  committedHasDueDate: boolean
  canEditDateTime: boolean
  allowClearRecurrence: boolean
}

export function DueDateComposeBody({
  stagedDueDate,
  stagedDueTime,
  stagedRrule,
  draftHasDueDate,
  canEditDateTime,
  allowClearRecurrence,
  onDueDateChange,
  onDueTimeChange,
  onRruleChange,
  onClear,
  onSave,
}: {
  stagedDueDate: Date
  stagedDueTime: Date
  stagedRrule: string | null
  draftHasDueDate: boolean
  canEditDateTime: boolean
  allowClearRecurrence: boolean
  onDueDateChange: (d: Date) => void
  onDueTimeChange: (d: Date) => void
  onRruleChange: (v: string | null) => void
  onClear: () => void
  onSave: () => void
}) {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.dueDatePanelContent}>
      <RNText style={styles.nestedTitle}>Date & time</RNText>
      <DateTimePicker
        value={stagedDueDate}
        mode="date"
        themeVariant="dark"
        display={Platform.OS === 'ios' ? 'inline' : 'default'}
        disabled={!canEditDateTime}
        onChange={(_, d) => {
          if (d) onDueDateChange(d)
        }}
      />
      <DateTimePicker
        value={stagedDueTime}
        mode="time"
        themeVariant="dark"
        is24Hour
        display={Platform.OS === 'ios' ? 'spinner' : 'default'}
        disabled={!canEditDateTime}
        onChange={(_, d) => {
          if (d) onDueTimeChange(d)
        }}
      />
      <View className="mt-3">
        <RNText className="text-sm text-secondary mb-2">Recurrence</RNText>
        <RecurrenceInput
          value={stagedRrule}
          onChange={onRruleChange}
          disabled={!canEditDateTime || !draftHasDueDate}
          allowNone={allowClearRecurrence}
        />
      </View>
      <View className="flex-row justify-end gap-3 mt-4">
        {canEditDateTime && allowClearRecurrence ? (
          <Pressable className="px-4 py-2 rounded-lg bg-card" onPress={onClear}>
            <RNText className="text-primary text-base">Clear date</RNText>
          </Pressable>
        ) : null}
        <Pressable className="px-4 py-2 rounded-lg bg-accent" onPress={onSave}>
          <RNText className="text-primary text-base font-medium">Save</RNText>
        </Pressable>
      </View>
    </ScrollView>
  )
}
