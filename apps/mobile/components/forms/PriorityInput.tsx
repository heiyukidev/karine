import { useFieldContext } from '@/components/forms/field-context'
import { colors } from '@/lib/design-tokens'
import { fieldTriggerClass } from '@/lib/input-styles'
import { ICON_SIZE_SM } from '@/lib/constants'
import { Priority } from '@karine/types'
import * as DropdownMenu from '@rn-primitives/dropdown-menu'
import { find, map } from 'lodash'
import { Check, ChevronDown } from 'lucide-react-native'
import React, { useMemo, useState } from 'react'
import { Pressable, Text as RNText, View } from 'react-native'
import { cn } from '~/lib/utils'

type PriorityRow = { name: string; value: Priority }

interface PriorityInputProps {
  value: Priority
  onChange: (value: Priority) => void
  disabled?: boolean
}

export const PriorityInput = ({ value = Priority.Neutral, onChange, disabled = false }: PriorityInputProps) => {
  const fieldContext = useFieldContext()
  const [open, setOpen] = useState(false)
  const options = useMemo<PriorityRow[]>(
    () => [
      { name: 'High', value: Priority.High },
      { name: 'Medium', value: Priority.Medium },
      { name: 'Neutral', value: Priority.Neutral },
      { name: 'Low', value: Priority.Low },
    ],
    [],
  )

  const selectedName = find(options, (o) => o.value === value)?.name ?? '--'
  const triggerA11yProps = fieldContext?.labelNativeId
    ? {
        accessibilityLabelledBy: fieldContext.labelNativeId,
        accessibilityValue: { text: selectedName },
      }
    : { accessibilityLabel: selectedName }
  const triggerClassName = cn(fieldTriggerClass, 'w-full', disabled && 'opacity-[0.55]')

  if (disabled) {
    return (
      <View accessible className={triggerClassName} accessibilityState={{ disabled: true }} {...triggerA11yProps}>
        <RNText className="text-left flex-1 min-w-0 text-base text-secondary">{selectedName}</RNText>
        <ChevronDown size={ICON_SIZE_SM} color={colors.textTertiary} strokeWidth={2} />
      </View>
    )
  }

  return (
    <DropdownMenu.Root onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>
        <Pressable
          className={triggerClassName}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          {...triggerA11yProps}
        >
          <RNText className="text-left flex-1 min-w-0 text-base text-primary">{selectedName}</RNText>
          <ChevronDown size={ICON_SIZE_SM} color={colors.textSecondary} strokeWidth={2} />
        </Pressable>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Overlay className="bg-scrim/30" />
        <DropdownMenu.Content
          className="bg-overlay p-1 rounded-lg border border-line min-w-[180px] z-50"
          sideOffset={6}
          align="start"
        >
          <DropdownMenu.RadioGroup value={value} onValueChange={(v) => onChange(v as Priority)}>
            {map(options, (opt) => (
              <DropdownMenu.RadioItem
                key={opt.value}
                value={opt.value}
                textValue={opt.name}
                className="flex-row items-center gap-2 min-h-11 px-3 py-2 rounded-md active:bg-selected"
              >
                <View className="flex-row items-center gap-2 flex-1">
                  <RNText className="text-primary flex-1 text-base">{opt.name}</RNText>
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
