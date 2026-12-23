import { useTaskImageExport } from '@/hooks/useTaskImageExport'
import { colors } from '@/lib/design-tokens'
import { withAlpha } from '@karine/design-tokens'
import { Text } from '@/components/ui/text'
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'

type ImageViewerTaskExportFooterProps = {
  showSave: boolean
  showShare: boolean
  bottomInset: number
}

export function ImageViewerTaskExportFooter({ showSave, showShare, bottomInset }: ImageViewerTaskExportFooterProps) {
  const { save, share, isSaving, isSharing } = useTaskImageExport()

  if (!showSave && !showShare) {
    return null
  }

  return (
    <View style={[styles.footer, { paddingBottom: Math.max(bottomInset, 12) }]}>
      {showSave ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save image"
          disabled={isSaving}
          onPress={save}
          style={styles.actionButton}
        >
          {isSaving ? (
            <ActivityIndicator color={colors.onScrim} size="small" />
          ) : (
            <Text className="text-base font-medium text-primary">Save</Text>
          )}
        </Pressable>
      ) : null}
      {showShare ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share image"
          disabled={isSharing}
          onPress={share}
          style={styles.actionButton}
        >
          {isSharing ? (
            <ActivityIndicator color={colors.onScrim} size="small" />
          ) : (
            <Text className="text-base font-medium text-primary">Share</Text>
          )}
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  actionButton: {
    minHeight: 44,
    minWidth: 72,
    borderRadius: 999,
    backgroundColor: withAlpha(colors.scrim, 0.5) as string,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
