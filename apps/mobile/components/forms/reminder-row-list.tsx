import { colors } from '@/lib/design-tokens'
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker'
import type { ReminderRow, ReminderTime } from '@karine/task-logic/reminder-chrome'
import { X } from 'lucide-react-native'
import { DateTime } from 'luxon'
import { map } from 'lodash'
import React, { useState } from 'react'
import { Platform, Pressable, Switch, Text as RNText, View } from 'react-native'
import type { ReminderRows } from '@/logic/reminderRows'

const pickerDate = (time: ReminderTime | null): Date =>
  DateTime.fromObject({ hour: time?.hour ?? 9, minute: time?.minute ?? 0 }).toJSDate()

const timeValue = (date: Date): string => DateTime.fromJSDate(date).toFormat('HH:mm')

export type ReminderTimePicker = {
  picking: { key: string; staged: Date } | null
  open: (key: string, time?: ReminderTime | null) => void
  stage: (key: string, staged: Date) => void
  close: () => void
}

export function useReminderTimePicker(): ReminderTimePicker {
  const [picking, setPicking] = useState<{ key: string; staged: Date } | null>(null)
  return {
    picking,
    open: (key, time = null) => setPicking({ key, staged: pickerDate(time) }),
    stage: (key, staged) => setPicking({ key, staged }),
    close: () => setPicking(null),
  }
}

/** Reminder rows with their clock, Every day switch, weekday chips and Add reminder; shared by Task and Habit owners. */
export function ReminderRowList({
  rows,
  sync,
  picker,
}: {
  rows: readonly ReminderRow[]
  sync: ReminderRows
  picker: ReminderTimePicker
}) {
  const { picking } = picker

  const commitTime = (row: ReminderRow, date: Date) => {
    picker.close()
    sync.edit(row, { kind: 'time', value: timeValue(date) })
  }

  const onPickerChange = (row: ReminderRow) => (event: DateTimePickerEvent, date?: Date) => {
    if (Platform.OS === 'android') {
      if (event.type === 'set' && date) commitTime(row, date)
      else picker.close()
      return
    }
    if (date) picker.stage(row.key, date)
  }

  return (
    <>
      {map(rows, (row) => (
        <View key={row.key} className="border-b border-line py-1.5" accessibilityLabel={row.label}>
          <View className="flex-row items-center gap-3">
            <Pressable
              onPress={() => picker.open(row.key, row.time)}
              className="min-h-11 justify-center rounded-md px-2 bg-card"
              accessibilityRole="button"
              accessibilityLabel={row.timeValue ? `Reminder time ${row.timeValue}` : 'Pick reminder time'}
            >
              <RNText className={row.timeValue ? 'text-base text-primary' : 'text-base text-secondary'}>
                {row.timeValue || '--:--'}
              </RNText>
            </Pressable>
            <View className="flex-row items-center gap-2">
              <Switch
                value={row.everyDay}
                onValueChange={(on) => sync.edit(row, { kind: 'everyDay', on })}
                trackColor={{ false: colors.textTertiary, true: colors.accent }}
                thumbColor={colors.text}
                accessibilityLabel="Every day"
              />
              <RNText className="text-sm text-secondary">Every day</RNText>
            </View>
            <View className="flex-1" />
            <Pressable
              onPress={() => void sync.removeRow(row)}
              className="min-h-11 min-w-11 items-center justify-center"
              accessibilityRole="button"
              accessibilityLabel="Remove reminder"
            >
              <X size={14} color={colors.textSecondary} />
            </Pressable>
          </View>
          <View className="flex-row flex-wrap gap-1">
            {map(row.chips, (chip) => (
              <Pressable
                key={chip.weekday}
                onPress={() => sync.edit(row, { kind: 'weekday', weekday: chip.weekday })}
                className={
                  chip.selected
                    ? 'min-h-8 min-w-10 items-center justify-center rounded-full bg-accent px-2'
                    : 'min-h-8 min-w-10 items-center justify-center rounded-full border border-line px-2'
                }
                accessibilityRole="button"
                accessibilityState={{ selected: chip.selected }}
                accessibilityLabel={chip.label}
              >
                <RNText className={chip.selected ? 'text-xs text-on-accent' : 'text-xs text-secondary'}>
                  {chip.label}
                </RNText>
              </Pressable>
            ))}
          </View>
          {row.canFire ? null : (
            <RNText className={row.warning ? 'pt-1 text-xs text-danger' : 'pt-1 text-xs text-secondary'}>
              {row.label}
            </RNText>
          )}
          {picking?.key === row.key ? (
            <View>
              <DateTimePicker
                value={picking.staged}
                mode="time"
                themeVariant="dark"
                is24Hour
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                onChange={onPickerChange(row)}
              />
              {Platform.OS === 'ios' ? (
                <Pressable
                  onPress={() => commitTime(row, picking.staged)}
                  className="min-h-11 items-end justify-center px-2"
                  accessibilityRole="button"
                  accessibilityLabel="Set reminder time"
                >
                  <RNText className="text-base font-semibold text-accent-text">Done</RNText>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      ))}
      <Pressable
        onPress={() => picker.open(sync.addBlankRow())}
        className="min-h-11 justify-center"
        accessibilityRole="button"
        accessibilityLabel="Add reminder"
      >
        <RNText className="text-base text-accent-text">+ Add reminder</RNText>
      </Pressable>
    </>
  )
}
