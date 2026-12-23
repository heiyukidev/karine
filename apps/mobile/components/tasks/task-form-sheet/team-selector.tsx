import { colors } from '@/lib/design-tokens'
import { fieldTriggerClass } from '@/lib/input-styles'
import { useActiveTeams } from '@/hooks/team'
import { ICON_SIZE_SM } from '@/lib/constants'
import * as DropdownMenu from '@rn-primitives/dropdown-menu'
import { TASK_FORM_SHEET_PORTAL_HOST, useTaskFormSheetDropdownTouch } from './context'
import { Check, ChevronDown, Inbox } from 'lucide-react-native'
import React, { useMemo, useState } from 'react'
import { map, find } from 'lodash'
import { Pressable, Text as RNText, View } from 'react-native'
import { cn } from '~/lib/utils'

export function TeamSelectorInline({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { teams } = useActiveTeams(value)
  const [open, setOpen] = useState(false)
  const options = useMemo(() => map(teams, (t) => ({ label: t.name, value: t._id })), [teams])
  const selectedOption = find(options, (o) => o.value === value)
  const selectedLabel = selectedOption?.label ?? 'Select a list'
  const isPlaceholder = !selectedOption
  const { setTeamDropdownLayerOpen, sheetMenuResetKey } = useTaskFormSheetDropdownTouch()

  return (
    <DropdownMenu.Root
      key={`team-dd-${sheetMenuResetKey}`}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        setTeamDropdownLayerOpen(nextOpen)
      }}
    >
      <DropdownMenu.Trigger asChild>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`List, ${selectedLabel}`}
          className={cn(fieldTriggerClass, 'w-full min-w-0 gap-2')}
        >
          <View className="shrink-0">
            <Inbox size={ICON_SIZE_SM} color={colors.textSecondary} strokeWidth={2} />
          </View>
          <RNText
            className={cn('flex-1 min-w-0 text-left text-base', isPlaceholder ? 'text-tertiary' : 'text-primary')}
            numberOfLines={1}
          >
            {selectedLabel}
          </RNText>
          <ChevronDown size={ICON_SIZE_SM} color={colors.textSecondary} strokeWidth={2} />
        </Pressable>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal hostName={TASK_FORM_SHEET_PORTAL_HOST}>
        <DropdownMenu.Overlay className="absolute inset-0 bg-scrim/30" />
        <DropdownMenu.Content
          className="bg-overlay p-1 rounded-lg border border-line min-w-[180px] z-50"
          sideOffset={6}
          align="start"
        >
          <DropdownMenu.RadioGroup value={value} onValueChange={onChange}>
            {map(options, (opt) => (
              <DropdownMenu.RadioItem
                key={opt.value}
                value={opt.value}
                textValue={opt.label}
                className="flex-row items-center gap-2 min-h-11 px-3 py-2 rounded-md active:bg-selected"
              >
                <View className="flex-row items-center gap-2 flex-1">
                  <RNText className="text-primary text-base flex-1">{opt.label}</RNText>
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
