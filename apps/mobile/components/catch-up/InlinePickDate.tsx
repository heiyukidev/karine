import React from 'react'
import { Platform, Pressable, Text, View } from 'react-native'
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker'
import { DateTime } from 'luxon'

import { useRevealOnLayout } from '@/components/catch-up/RevealScrollView'

export const tomorrowDate = (): Date => DateTime.now().plus({ days: 1 }).startOf('day').toJSDate()

export const localDay = (date: Date): string => DateTime.fromJSDate(date).toFormat('yyyy-LL-dd')

interface Props {
  value: Date
  confirmLabel: string
  confirmAccessibilityLabel: string
  onChange: (date: Date) => void
  onCancel: () => void
  onConfirm: (date: Date) => void
}

/**
 * Pick date for a Review card: an inline calendar with Cancel and a confirm button on iOS,
 * the system dialog on Android. Scrolls itself fully into view when it opens.
 */
export function InlinePickDate({
  value,
  confirmLabel,
  confirmAccessibilityLabel,
  onChange,
  onCancel,
  onConfirm,
}: Props) {
  const reveal = useRevealOnLayout()

  const onPickerChange = (event: DateTimePickerEvent, date?: Date) => {
    if (Platform.OS === 'android') {
      if (event.type === 'set' && date) onConfirm(date)
      else onCancel()
      return
    }
    if (date) onChange(date)
  }

  return (
    <View className="mt-2" ref={reveal.ref} onLayout={reveal.onLayout}>
      <DateTimePicker
        value={value}
        mode="date"
        themeVariant="dark"
        minimumDate={tomorrowDate()}
        display={Platform.OS === 'ios' ? 'inline' : 'default'}
        onChange={onPickerChange}
      />
      {Platform.OS === 'ios' ? (
        <View className="flex-row justify-end gap-4">
          <Pressable
            onPress={onCancel}
            className="min-h-11 justify-center px-2"
            accessibilityRole="button"
            accessibilityLabel="Cancel pick date"
          >
            <Text className="text-base text-secondary">Cancel</Text>
          </Pressable>
          <Pressable
            onPress={() => onConfirm(value)}
            className="min-h-11 justify-center px-2"
            accessibilityRole="button"
            accessibilityLabel={confirmAccessibilityLabel}
          >
            <Text className="text-base font-semibold text-accent-text">{confirmLabel}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}
