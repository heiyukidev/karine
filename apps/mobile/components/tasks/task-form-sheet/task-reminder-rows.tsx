import { colors } from '@/lib/design-tokens'
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker'
import type {
  TaskReminderEdit,
  TaskReminderNotify,
  TaskReminderRow,
  TaskReminderRowState,
} from '@karine/task-logic/reminder-chrome'
import { X } from 'lucide-react-native'
import { DateTime } from 'luxon'
import { map } from 'lodash'
import React, { useState } from 'react'
import { Platform, Pressable, Switch, Text as RNText, View } from 'react-native'
import type { ReminderRows } from '@/logic/reminderRows'

type TaskRows = ReminderRows<TaskReminderRowState, TaskReminderEdit, TaskReminderNotify>
type PickMode = 'date' | 'time'

export type TaskReminderPicker = {
  picking: { key: string; mode: PickMode; staged: Date } | null
  open: (key: string, mode: PickMode, row?: TaskReminderRow) => void
  stage: (staged: Date) => void
  close: () => void
}

// A row with no time starts the wheel at the next full hour, so taking it as-is never makes a one-shot that already rang.
const pickerDate = (row: TaskReminderRow | undefined): Date => {
  const nextHour = DateTime.now().plus({ hours: 1 }).startOf('hour')
  const date = row?.dateValue ? DateTime.fromISO(row.dateValue) : nextHour
  return date.set({ hour: row?.time?.hour ?? nextHour.hour, minute: row?.time?.minute ?? 0 }).toJSDate()
}

export function useTaskReminderPicker(): TaskReminderPicker {
  const [picking, setPicking] = useState<TaskReminderPicker['picking']>(null)
  return {
    picking,
    open: (key, mode, row) => setPicking({ key, mode, staged: pickerDate(row) }),
    stage: (staged) => setPicking((current) => (current ? { ...current, staged } : current)),
    close: () => setPicking(null),
  }
}

const dateLabel = (row: TaskReminderRow): string =>
  row.dateValue ? DateTime.fromISO(row.dateValue).toFormat('ccc d LLL') : 'Pick date'

const editFor = (mode: PickMode, date: Date): TaskReminderEdit =>
  mode === 'date'
    ? { kind: 'date', value: DateTime.fromJSDate(date).toISODate() ?? '' }
    : { kind: 'time', value: DateTime.fromJSDate(date).toFormat('HH:mm') }

/** Task Reminder rows: a date and a time that ring once, Until done to repeat on picked days, and Rung rows struck through. */
export function TaskReminderRowList({
  rows,
  sync,
  picker,
}: {
  rows: readonly TaskReminderRow[]
  sync: TaskRows
  picker: TaskReminderPicker
}) {
  const { picking } = picker
  // A Rung row opens its date and time when tapped, so moving it into the future can arm it again.
  const [reopened, setReopened] = useState<ReadonlySet<string>>(new Set())

  const commit = (row: TaskReminderRow, mode: PickMode, date: Date) => {
    picker.close()
    sync.edit(row, editFor(mode, date))
  }

  const onPickerChange = (row: TaskReminderRow, mode: PickMode) => (event: DateTimePickerEvent, date?: Date) => {
    if (Platform.OS === 'android') {
      if (event.type === 'set' && date) commit(row, mode, date)
      else picker.close()
      return
    }
    if (date) picker.stage(date)
  }

  return (
    <>
      {map(rows, (row) => {
        const struck = row.rung && !reopened.has(row.key)
        return (
          <View
            key={row.key}
            className={row.muted ? 'border-b border-line py-1.5 opacity-50' : 'border-b border-line py-1.5'}
            accessibilityLabel="Reminder"
          >
            <View className="flex-row items-center gap-2">
              {struck ? (
                <Pressable
                  onPress={() => setReopened(new Set(reopened).add(row.key))}
                  className="min-h-11 flex-1 flex-row items-center gap-2"
                  accessibilityRole="button"
                  accessibilityLabel={`Rung ${dateLabel(row)}, ${row.timeValue}. Edit to remind again.`}
                >
                  <RNText className="text-base text-secondary line-through">
                    {dateLabel(row)}, {row.timeValue}
                  </RNText>
                  <RNText className="text-xs text-secondary">Rang</RNText>
                </Pressable>
              ) : (
                <>
                  <Pressable
                    onPress={() => picker.open(row.key, 'date', row)}
                    className="min-h-11 justify-center rounded-md bg-card px-2"
                    accessibilityRole="button"
                    accessibilityLabel={`Reminder date ${dateLabel(row)}`}
                  >
                    <RNText className="text-base text-primary">{dateLabel(row)}</RNText>
                  </Pressable>
                  <Pressable
                    onPress={() => picker.open(row.key, 'time', row)}
                    className="min-h-11 justify-center rounded-md bg-card px-2"
                    accessibilityRole="button"
                    accessibilityLabel={row.timeValue ? `Reminder time ${row.timeValue}` : 'Pick reminder time'}
                  >
                    <RNText className={row.timeValue ? 'text-base text-primary' : 'text-base text-secondary'}>
                      {row.timeValue || '--:--'}
                    </RNText>
                  </Pressable>
                  <View className="flex-1" />
                  <Switch
                    value={row.untilDone}
                    onValueChange={(on) => sync.edit(row, { kind: 'untilDone', on })}
                    trackColor={{ false: colors.textTertiary, true: colors.accent }}
                    thumbColor={colors.text}
                    accessibilityLabel="Until done"
                  />
                  <RNText className="text-sm text-secondary">Until done</RNText>
                </>
              )}
              <Pressable
                onPress={() => void sync.removeRow(row)}
                className="min-h-11 min-w-11 items-center justify-center"
                accessibilityRole="button"
                accessibilityLabel="Remove reminder"
              >
                <X size={14} color={colors.textSecondary} />
              </Pressable>
            </View>
            {row.untilDone && !struck ? (
              <View className="flex-row items-center gap-2 pt-1">
                <RNText className="text-xs text-secondary">then every</RNText>
                <View className="flex-row gap-0.5">
                  {map(row.chips, (chip) => (
                    <Pressable
                      key={chip.weekday}
                      onPress={() => sync.edit(row, { kind: 'weekday', weekday: chip.weekday })}
                      className={
                        chip.selected
                          ? 'h-8 w-8 items-center justify-center rounded-full bg-accent'
                          : 'h-8 w-8 items-center justify-center rounded-full'
                      }
                      accessibilityRole="button"
                      accessibilityState={{ selected: chip.selected }}
                      accessibilityLabel={chip.label}
                    >
                      <RNText className={chip.selected ? 'text-xs text-on-accent' : 'text-xs text-secondary'}>
                        {chip.label[0]}
                      </RNText>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
            {row.hint && row.timeValue ? <RNText className="pt-1 text-xs text-danger">{row.hint}</RNText> : null}
            {picking?.key === row.key ? (
              <View>
                <DateTimePicker
                  value={picking.staged}
                  mode={picking.mode}
                  themeVariant="dark"
                  is24Hour
                  display={Platform.OS === 'ios' ? (picking.mode === 'date' ? 'inline' : 'spinner') : 'default'}
                  onChange={onPickerChange(row, picking.mode)}
                />
                {Platform.OS === 'ios' ? (
                  <Pressable
                    onPress={() => commit(row, picking.mode, picking.staged)}
                    className="min-h-11 items-end justify-center px-2"
                    accessibilityRole="button"
                    accessibilityLabel={picking.mode === 'date' ? 'Set reminder date' : 'Set reminder time'}
                  >
                    <RNText className="text-base font-semibold text-accent-text">Done</RNText>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
        )
      })}
      <Pressable
        onPress={() => picker.open(sync.addBlankRow(), 'time')}
        className="min-h-11 justify-center"
        accessibilityRole="button"
        accessibilityLabel="Add reminder"
      >
        <RNText className="text-base text-accent-text">+ Add reminder</RNText>
      </Pressable>
    </>
  )
}
