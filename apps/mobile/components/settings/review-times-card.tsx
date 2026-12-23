import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker'
import { REVIEW_WEEKDAY_OPTIONS, reviewTimeValue } from '@karine/task-logic/review-season'
import type { ReviewTime, ReviewTimes } from '@karine/types/catch-up'
import { DateTime } from 'luxon'
import { find, map } from 'lodash'
import React, { useState } from 'react'
import { Modal, Platform, Pressable, Text as RNText, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors } from '@/lib/design-tokens'
import { Text } from '@/components/ui/text'

type TimedKind = keyof ReviewTimes

const ROWS: ReadonlyArray<{ kind: TimedKind; label: string }> = [
  { kind: 'startTheDay', label: 'Start the day' },
  { kind: 'closeOut', label: 'Close out' },
  { kind: 'weeklyReview', label: 'Weekly review' },
]

const pickerDate = (time: ReviewTime): Date => DateTime.fromObject({ hour: time.hour, minute: time.minute }).toJSDate()

const timeFromDate = (date: Date): ReviewTime => {
  const local = DateTime.fromJSDate(date)
  return { hour: local.hour, minute: local.minute }
}

/** Review times: when each Review comes into season. Writes go online-direct. */
export function ReviewTimesCard({
  reviewTimes,
  onChange,
  disabled,
}: {
  reviewTimes: ReviewTimes
  onChange: (patch: Partial<ReviewTimes>) => void
  disabled?: boolean
}) {
  const [picking, setPicking] = useState<{ kind: TimedKind; staged: Date } | null>(null)
  const { bottom } = useSafeAreaInsets()
  const pickingLabel = find(ROWS, (row) => row.kind === picking?.kind)?.label ?? ''

  const commit = (kind: TimedKind, date: Date) => {
    setPicking(null)
    const time = timeFromDate(date)
    onChange(kind === 'weeklyReview' ? { weeklyReview: { ...reviewTimes.weeklyReview, ...time } } : { [kind]: time })
  }

  const onPickerChange = (kind: TimedKind) => (event: DateTimePickerEvent, date?: Date) => {
    if (Platform.OS === 'android') {
      if (event.type === 'set' && date) commit(kind, date)
      else setPicking(null)
      return
    }
    if (date) setPicking({ kind, staged: date })
  }

  return (
    <View className="bg-card rounded-lg p-5 mb-6">
      <Text className="text-primary text-base font-semibold">Review times</Text>
      <Text className="text-secondary text-sm mt-1 leading-relaxed">
        When each Review comes into season. Every Review stays open at any time.
      </Text>
      {map(ROWS, ({ kind, label }) => (
        <View key={kind} className="border-b border-line py-1.5">
          <View className="flex-row items-center justify-between min-h-11">
            <Text className="text-primary text-base">{label}</Text>
            <Pressable
              onPress={() => setPicking({ kind, staged: pickerDate(reviewTimes[kind]) })}
              disabled={disabled}
              className="min-h-11 justify-center rounded-md px-2"
              accessibilityRole="button"
              accessibilityLabel={`${label} time ${reviewTimeValue(reviewTimes[kind])}`}
            >
              <RNText className="text-base text-primary">{reviewTimeValue(reviewTimes[kind])}</RNText>
            </Pressable>
          </View>
          {kind === 'weeklyReview' ? (
            <View className="flex-row flex-wrap gap-1 pb-1">
              {map(REVIEW_WEEKDAY_OPTIONS, (option) => {
                const selected = option.weekday === reviewTimes.weeklyReview.weekday
                return (
                  <Pressable
                    key={option.weekday}
                    onPress={() => onChange({ weeklyReview: { ...reviewTimes.weeklyReview, weekday: option.weekday } })}
                    disabled={disabled || selected}
                    className={
                      selected
                        ? 'min-h-8 min-w-10 items-center justify-center rounded-full bg-accent px-2'
                        : 'min-h-8 min-w-10 items-center justify-center rounded-full border border-line px-2'
                    }
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`Weekly review on ${option.label}`}
                  >
                    <RNText className={selected ? 'text-xs text-on-accent' : 'text-xs text-secondary'}>
                      {option.label.slice(0, 3)}
                    </RNText>
                  </Pressable>
                )
              })}
            </View>
          ) : null}
        </View>
      ))}
      {picking && Platform.OS === 'android' ? (
        <DateTimePicker
          value={picking.staged}
          mode="time"
          is24Hour
          display="default"
          onChange={onPickerChange(picking.kind)}
        />
      ) : null}
      {Platform.OS === 'ios' ? (
        <Modal
          visible={picking !== null}
          transparent
          animationType="slide"
          onRequestClose={() => setPicking(null)}
          statusBarTranslucent
        >
          <Pressable
            className="flex-1"
            style={{ backgroundColor: colors.backdropScrim }}
            onPress={() => setPicking(null)}
            accessibilityRole="button"
            accessibilityLabel="Close Review time picker"
          />
          {picking ? (
            <View className="bg-card rounded-t-2xl px-4 pt-2" style={{ paddingBottom: bottom + 16 }}>
              <View className="flex-row items-center justify-between min-h-11">
                <Pressable
                  onPress={() => setPicking(null)}
                  className="min-h-11 justify-center px-2"
                  accessibilityRole="button"
                  accessibilityLabel={`Cancel ${pickingLabel} time`}
                >
                  <RNText className="text-base text-secondary">Cancel</RNText>
                </Pressable>
                <RNText className="text-base font-semibold text-primary">{pickingLabel}</RNText>
                <Pressable
                  onPress={() => commit(picking.kind, picking.staged)}
                  className="min-h-11 justify-center px-2"
                  accessibilityRole="button"
                  accessibilityLabel={`Set ${pickingLabel} time`}
                >
                  <RNText className="text-base font-semibold text-accent-text">Done</RNText>
                </Pressable>
              </View>
              <DateTimePicker
                value={picking.staged}
                mode="time"
                themeVariant="dark"
                is24Hour
                display="spinner"
                onChange={onPickerChange(picking.kind)}
              />
            </View>
          ) : null}
        </Modal>
      ) : null}
    </View>
  )
}
