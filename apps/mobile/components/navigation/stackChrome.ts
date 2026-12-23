import { colors, taskFabTokens } from '@/lib/design-tokens'
import type { ViewStyle } from 'react-native'

export const STACK_BODY_HORIZONTAL_PADDING = 16
export const STACK_BODY_TOP_PADDING = 16

export const stackScreenRootStyle: ViewStyle = {
  flex: 1,
  backgroundColor: colors.bgApp,
}

export const stackBodyScrollStyle: ViewStyle = {
  flex: 1,
  paddingHorizontal: STACK_BODY_HORIZONTAL_PADDING,
  paddingTop: STACK_BODY_TOP_PADDING,
}

export const stackScrollContentStyle: ViewStyle = {
  flexGrow: 1,
  paddingBottom: taskFabTokens.listClearance,
}

export const STACK_BACK_BUTTON_A11Y = {
  accessibilityRole: 'button' as const,
  accessibilityLabel: 'Back',
} as const
