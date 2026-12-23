import { colors } from '@/lib/design-tokens'
import { fieldTriggerClass } from '@/lib/input-styles'
import { recurrencePickerOptions, rruleToText } from '@karine/recurrence/display'
import { ICON_SIZE_SM } from '@/lib/constants'
import * as DropdownMenu from '@rn-primitives/dropdown-menu'
import { find, map } from 'lodash'
import { Check, ChevronDown } from 'lucide-react-native'
import React, { useMemo } from 'react'
import { Pressable, Text as RNText, View } from 'react-native'
import { cn } from '~/lib/utils'

type RruleRow = { label: string; value: string }

const toRowValue = (v: string | null): string => v ?? 'none'
const fromRowValue = (v: string): string | null => (v === 'none' ? null : v)

interface RecurrenceInputProps {
  value: string | null
  onChange: (value: string | null) => void
  disabled?: boolean
  allowNone?: boolean
}

export const RecurrenceInput = ({ value, onChange, disabled = false, allowNone = true }: RecurrenceInputProps) => {
  const data = useMemo<RruleRow[]>(
    () =>
      map(recurrencePickerOptions(allowNone), (option) => ({
        label: option.label,
        value: toRowValue(option.value),
      })),
    [allowNone],
  )

  const selectedValue = toRowValue(value)
  const selectedRow = find(data, (r) => r.value.toUpperCase() === selectedValue.toUpperCase())
  const triggerLabel = useMemo(() => {
    if (selectedRow) return selectedRow.label
    if (value !== null) return rruleToText(value) ?? 'Custom recurrence'
    return 'Recurrence frequency'
  }, [selectedRow, value])

  const triggerClassName = cn(fieldTriggerClass, 'w-full gap-2', disabled && 'opacity-[0.55]')

  if (disabled) {
    return (
      <View className={triggerClassName}>
        <RNText className="text-secondary text-base flex-1">{triggerLabel}</RNText>
        <ChevronDown size={ICON_SIZE_SM} color={colors.textTertiary} strokeWidth={2} />
      </View>
    )
  }

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Pressable className={triggerClassName}>
          <RNText className="text-primary text-base flex-1">{triggerLabel}</RNText>
          <ChevronDown size={ICON_SIZE_SM} color={colors.text} strokeWidth={2} />
        </Pressable>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Overlay className="bg-scrim/30" />
        <DropdownMenu.Content
          className="bg-overlay p-1 rounded-lg border border-line min-w-[180px] z-50"
          sideOffset={6}
          align="start"
        >
          <DropdownMenu.RadioGroup value={selectedValue} onValueChange={(v) => onChange(fromRowValue(v))}>
            {map(data, (row) => (
              <DropdownMenu.RadioItem
                key={row.value}
                value={row.value}
                textValue={row.label}
                className="flex-row items-center gap-2 min-h-11 px-3 py-2 rounded-md active:bg-selected"
              >
                <View className="flex-row items-center gap-2 flex-1">
                  <RNText className="text-primary flex-1 text-base">{row.label}</RNText>
                  <DropdownMenu.ItemIndicator>
                    <Check size={ICON_SIZE_SM} color={colors.accent} strokeWidth={2} />
                  </DropdownMenu.ItemIndicator>
                </View>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
