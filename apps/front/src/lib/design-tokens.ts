import { colorTokens } from './color-tokens'

export { colorTokens }

export const colors = {
  ...colorTokens,
} as const

export const inputTokens = {
  controlHeightMobile: 44,
  controlHeightDesktop: 32,
  minHeightMobile: 44,
  minHeightDesktop: 32,
  radius: 6,
  radiusChip: 10,
  paddingX: 8,
  paddingY: 8,
  titleFontSize: 16,
  descriptionFontSize: 14,
  defaultFontSize: 16,
  labelFontSize: 14,
} as const
