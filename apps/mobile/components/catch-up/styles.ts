import type { TextStyle, ViewStyle } from 'react-native'
import { colors } from '@/lib/design-tokens'

const CATCH_UP_CARD_PADDING = 16
const CATCH_UP_CARD_BORDER_RADIUS = 12

export const catchUpScreenBodyStyle: ViewStyle = {
  flex: 1,
}

export const catchUpTitleTextStyle: TextStyle = {
  color: colors.text,
}

export const catchUpMutedTextStyle: TextStyle = {
  color: colors.textSecondary,
}

export const catchUpOverdueTextStyle: TextStyle = {
  color: colors.danger,
}

export const catchUpDueTodayTextStyle: TextStyle = {
  color: colors.text,
}

export const catchUpCardSurfaceStyle: ViewStyle = {
  backgroundColor: colors.bgCard,
  padding: CATCH_UP_CARD_PADDING,
  borderRadius: CATCH_UP_CARD_BORDER_RADIUS,
}
