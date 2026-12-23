import { colors, inputTokens } from '@/lib/design-tokens'
import { radius } from '@karine/design-tokens'
import { inputStyles } from '@/lib/input-styles'
import { DateTime } from 'luxon'
import { StyleSheet } from 'react-native'

export const selectFormValues = (s: unknown) => (s as { values: any }).values
export const selectIsSubmitting = (s: unknown) => (s as { isSubmitting: boolean }).isSubmitting

export const TAG_ACCENT = colors.accent

export function formatDateChip(d: Date): string {
  return DateTime.fromJSDate(d).toFormat('yyyy-MM-dd')
}

export const styles = StyleSheet.create({
  background: {
    backgroundColor: colors.bgApp,
  },
  indicator: {
    backgroundColor: colors.textTertiary,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 16,
    backgroundColor: colors.bgApp,
  },
  titleInput: inputStyles.composeTitleEdit,
  descriptionInput: inputStyles.description,
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    paddingBottom: 4,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: inputTokens.minHeightMobile,
    paddingHorizontal: 10,
    borderRadius: inputTokens.radiusChip,
    backgroundColor: colors.bgCard,
  },
  chipLabel: {
    color: colors.textSecondary,
    fontSize: 14,
    maxWidth: 120,
  },
  chipLabelActive: {
    color: colors.accentText,
  },
  chipPressed: {
    opacity: 0.75,
  },
  rootFlex: {
    flex: 1,
  },
  titleInputMinWidth: {
    minWidth: 0,
  },
  formSections: {
    gap: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  completeButton: {
    width: inputTokens.minHeightMobile,
    height: inputTokens.minHeightMobile,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  attachSection: {
    gap: 8,
  },
  attachAddRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: inputTokens.minHeightMobile,
    borderRadius: inputTokens.radius,
    backgroundColor: colors.bgCard,
    paddingRight: inputTokens.paddingX,
  },
  attachAddIcon: {
    width: inputTokens.minHeightMobile,
    height: inputTokens.minHeightMobile,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  attachAddLabel: {
    color: colors.textSecondary,
    fontSize: inputTokens.descriptionFontSize,
    flex: 1,
  },
  googleSyncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.bgCard,
    borderRadius: inputTokens.radius,
  },
  googleSyncBannerText: {
    color: colors.textSecondary,
    fontSize: inputTokens.descriptionFontSize,
    flex: 1,
  },
  fieldLockedGoogle: {
    opacity: 0.55,
    color: colors.textTertiary,
  },
  footerEdit: {
    marginTop: 4,
  },
  footerTeamFull: {
    flex: 1,
  },
  submitButtonDisabled: {
    backgroundColor: colors.surfaceSelected,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    gap: 12,
  },
  footerTeam: {
    flex: 1,
    minWidth: 0,
  },
  submitButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePreviewWrap: {
    marginTop: 8,
    position: 'relative',
    alignSelf: 'flex-start',
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  imagePreview: {
    width: 160,
    height: 120,
  },
  imagePreviewRemove: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.backdropScrim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePreviewActions: {
    position: 'absolute',
    top: 6,
    left: 6,
    flexDirection: 'row',
    gap: 8,
  },
  imagePreviewAction: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.backdropScrim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dueDatePanelContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: colors.bgApp,
  },
  nestedTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 12,
  },
  titleInputWrap: {
    position: 'relative',
    flex: 1,
  },
  captureAttachStrip: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    gap: 8,
    marginBottom: 10,
  },
  captureAttachChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: 180,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: inputTokens.radiusChip,
    backgroundColor: colors.bgCard,
  },
  captureAttachChipThumb: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
  },
  captureAttachChipLabel: {
    color: colors.textSecondary,
    fontSize: 14,
    flexShrink: 1,
  },
  captureAttachExpandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    gap: 8,
    paddingVertical: 8,
    marginBottom: 4,
  },
  captureAttachExpandAction: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    gap: 4,
  },
  captureAttachExpandLabel: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  captureFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 8,
  },
  captureAttachToggle: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  captureAttachToggleActive: {
    backgroundColor: colors.bgCard,
    borderRadius: 22,
  },
})
