import { colors } from '@/lib/design-tokens'
import { useTaskForm } from '@/hooks/useTaskForm'
import { ICON_SIZE, ICON_SIZE_SM } from '@/lib/constants'
import type { TaskEditChromeFieldLock, TaskEditChromeOverflowItem } from '@karine/task-logic/edit'
import * as DropdownMenu from '@rn-primitives/dropdown-menu'
import { useStore } from '@tanstack/react-form'
import { get, map } from 'lodash'
import { Archive, Ban, Calendar, MoreHorizontal, Play, RotateCcw, Trash2 } from 'lucide-react-native'
import React, { useCallback, useState } from 'react'
import { Alert, Pressable, Text as RNText, View } from 'react-native'

import { TASK_FORM_SHEET_PORTAL_HOST, useTaskFormSheetDropdownTouch } from './context'
import { formatDateChip, selectFormValues, styles } from './styles'

const OVERFLOW_LABELS: Record<TaskEditChromeOverflowItem, string> = {
  archive: 'Archive',
  unarchive: 'Unarchive',
  end: 'End',
  resume: 'Resume',
  delete: 'Delete',
}

export function ChipsRow({
  form,
  hasDueDate,
  onOpenDateSheet,
  overflowItems,
  fieldLock,
  archive,
  unarchive,
  pause,
  resume,
  delete: deleteTask,
}: {
  form: ReturnType<typeof useTaskForm>['form']
  hasDueDate: boolean
  onOpenDateSheet: () => void
  overflowItems: TaskEditChromeOverflowItem[]
  fieldLock: TaskEditChromeFieldLock
  archive: () => void
  unarchive: () => void
  pause: () => void
  resume: () => void
  delete: () => void
}) {
  const formValues = useStore(form.store, selectFormValues)
  const [activeChip, setActiveChip] = useState<'overflow' | null>(null)
  const { setChipDropdownLayerOpen, sheetMenuResetKey } = useTaskFormSheetDropdownTouch()
  const dateLockedAlert = get(fieldLock, 'dateLockedAlert')
  const canEditDateTime = get(fieldLock, 'canEditDateTime') === true
  const showOverflow = overflowItems.length > 0

  const overflowRemountKey = activeChip !== 'overflow' && activeChip !== null ? activeChip : 'idle'

  const dateLabel = hasDueDate ? formatDateChip(formValues.dueDate) : 'Date'

  const openDate = useCallback(() => {
    if (!canEditDateTime && dateLockedAlert) {
      Alert.alert(get(dateLockedAlert, 'title'), get(dateLockedAlert, 'body'))
      return
    }
    onOpenDateSheet()
  }, [canEditDateTime, dateLockedAlert, onOpenDateSheet])

  const overflowPress = {
    archive,
    unarchive,
    end: pause,
    resume,
    delete: deleteTask,
  }

  return (
    <View key={`chip-row-${sheetMenuResetKey}`} style={styles.chipRow}>
      <Pressable
        style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}
        onPress={openDate}
        accessibilityLabel="Start date"
      >
        <Calendar size={ICON_SIZE} color={hasDueDate ? colors.accent : colors.textSecondary} strokeWidth={2} />
        <RNText style={[styles.chipLabel, hasDueDate ? styles.chipLabelActive : undefined]} numberOfLines={1}>
          {dateLabel}
        </RNText>
      </Pressable>

      {showOverflow ? (
        <DropdownMenu.Root
          key={`ov-${overflowRemountKey}`}
          onOpenChange={(open) => {
            setActiveChip(open ? 'overflow' : null)
            setChipDropdownLayerOpen(open)
          }}
        >
          <DropdownMenu.Trigger asChild>
            <Pressable
              style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}
              accessibilityLabel="More actions"
            >
              <MoreHorizontal size={ICON_SIZE} color={colors.textSecondary} strokeWidth={2} />
            </Pressable>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal hostName={TASK_FORM_SHEET_PORTAL_HOST}>
            <DropdownMenu.Overlay className="absolute inset-0 bg-scrim/30" />
            <DropdownMenu.Content
              className="bg-overlay p-1 rounded-lg border border-line min-w-[180px] z-50"
              align="end"
              sideOffset={6}
            >
              {map(overflowItems, (item) => (
                <DropdownMenu.Item
                  key={item}
                  onPress={get(overflowPress, item)}
                  className="px-3 py-2.5 rounded-md active:bg-selected"
                >
                  <View className="flex-row items-center gap-2">
                    {item === 'delete' ? (
                      <Trash2 size={ICON_SIZE_SM} color={colors.danger} />
                    ) : item === 'archive' ? (
                      <Archive size={ICON_SIZE_SM} color={colors.text} />
                    ) : item === 'end' ? (
                      <Ban size={ICON_SIZE_SM} color={colors.text} />
                    ) : item === 'resume' ? (
                      <Play size={ICON_SIZE_SM} color={colors.text} />
                    ) : (
                      <RotateCcw size={ICON_SIZE_SM} color={colors.text} />
                    )}
                    <RNText className={item === 'delete' ? 'text-danger text-base' : 'text-primary text-base'}>
                      {get(OVERFLOW_LABELS, item)}
                    </RNText>
                  </View>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : null}
    </View>
  )
}
