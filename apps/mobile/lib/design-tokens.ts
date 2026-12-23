import { trim } from 'lodash'
import { TAG_TINT_ALPHA, radius, tagTint as packageTagTint, themeColors, withAlpha } from '@karine/design-tokens'
import { PRIORITY_BORDER_HEX_COLORS } from '@karine/task-logic/pipeline'

const palette = themeColors('dark')

/** Dark-theme role colours from @karine/design-tokens (same names as web `colorTokens`). */
export const colors = {
  ...palette,
  backdropScrim: withAlpha(palette.scrim, 0.55) as string,
} as const

export const priorityColors = PRIORITY_BORDER_HEX_COLORS

/** Tag chip fill: tag colour at 36% (same as web); untinted tags fall back to tertiary text. */
export const tagTint = (color: string | null | undefined): string =>
  packageTagTint(trim(color ?? ''), TAG_TINT_ALPHA) ?? (withAlpha(palette.textTertiary, TAG_TINT_ALPHA) as string)

export const inputTokens = {
  controlHeightMobile: 44,
  controlHeightDesktop: 32,
  minHeightMobile: 44,
  minHeightDesktop: 32,
  radius: radius.md,
  radiusChip: radius.lg,
  paddingX: 8,
  paddingY: 8,
  titleFontSize: 16,
  descriptionFontSize: 14,
  descriptionMaxHeight: 192,
  defaultFontSize: 16,
  labelFontSize: 14,
} as const

export const navigationHeaderOptions = {
  headerStyle: { backgroundColor: colors.bgApp },
  headerTintColor: colors.text,
} as const

export const taskFabTokens = {
  size: 56,
  margin: 16,
  listClearance: 72,
} as const
