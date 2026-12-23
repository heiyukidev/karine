import { colors } from '@/lib/design-tokens'
import React from 'react'
import { Modal, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { map } from 'lodash'
import { ChevronRight } from 'lucide-react-native'
import { reviewPickerRowA11yLabel, type ReviewPickerRow } from '@/logic/review'

interface Props {
  visible: boolean
  rows: ReviewPickerRow[]
  onPick: (row: ReviewPickerRow) => void
  onDismiss: () => void
}

/** The Review picker: every Review kind with its card count, in-season kinds first and marked. */
export function ReviewPickerSheet({ visible, rows, onPick, onDismiss }: Props) {
  const { bottom } = useSafeAreaInsets()

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onDismiss} statusBarTranslucent>
      <Pressable
        className="flex-1"
        style={{ backgroundColor: colors.backdropScrim }}
        onPress={onDismiss}
        accessibilityRole="button"
        accessibilityLabel="Close Review picker"
      />
      <View className="bg-card rounded-t-2xl px-4 pt-4" style={{ paddingBottom: bottom + 16 }}>
        <Text className="text-base text-primary font-semibold mb-2">Review</Text>
        {map(rows, (row) => (
          <Pressable
            key={row.kind}
            onPress={() => onPick(row)}
            accessibilityRole="button"
            accessibilityLabel={reviewPickerRowA11yLabel(row)}
            className="flex-row items-center justify-between min-h-14 py-3 border-b border-line"
          >
            <View className="flex-row items-center gap-2 flex-1 pr-3">
              {row.inSeason ? <View className="w-2 h-2 rounded-full bg-accent" /> : null}
              <Text className={`text-base text-primary ${row.inSeason ? 'font-semibold' : ''}`}>{row.label}</Text>
              {row.inSeason ? <Text className="text-xs text-accent-text">Now</Text> : null}
            </View>
            <View className="flex-row items-center gap-1">
              <Text className="text-sm text-secondary">{row.count === null ? '' : String(row.count)}</Text>
              <ChevronRight size={18} color={colors.textSecondary} />
            </View>
          </Pressable>
        ))}
      </View>
    </Modal>
  )
}
