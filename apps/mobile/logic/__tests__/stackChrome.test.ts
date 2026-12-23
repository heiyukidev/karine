import { describe, expect, it } from 'vitest'
import { assign, pick } from 'lodash'
import { colors, taskFabTokens } from '@/lib/design-tokens'
import {
  STACK_BACK_BUTTON_A11Y,
  STACK_BODY_HORIZONTAL_PADDING,
  STACK_BODY_TOP_PADDING,
  stackBodyScrollStyle,
  stackScreenRootStyle,
  stackScrollContentStyle,
} from '@/components/navigation/stackChrome'

describe('stackChrome', () => {
  describe('stackScreenRootStyle', () => {
    it('fills the screen so stack body is not clipped on iOS', () => {
      expect(pick(stackScreenRootStyle, ['flex', 'backgroundColor'])).toEqual({
        flex: 1,
        backgroundColor: colors.bgApp,
      })
    })

    it('regresses blank stack when flex is removed from root style', () => {
      const withoutFlex = assign({}, stackScreenRootStyle, { flex: undefined })
      expect(withoutFlex.flex).toBeUndefined()
      expect(stackScreenRootStyle.flex).toBe(1)
    })
  })

  describe('stackBodyScrollStyle', () => {
    it('fills remaining screen height so stack body is not clipped on iOS', () => {
      expect(pick(stackBodyScrollStyle, ['flex', 'paddingHorizontal', 'paddingTop'])).toEqual({
        flex: 1,
        paddingHorizontal: STACK_BODY_HORIZONTAL_PADDING,
        paddingTop: STACK_BODY_TOP_PADDING,
      })
    })

    it('regresses blank stack when flex is removed from scroll style', () => {
      const withoutFlex = assign({}, stackBodyScrollStyle, { flex: undefined })
      expect(withoutFlex.flex).toBeUndefined()
      expect(stackBodyScrollStyle.flex).toBe(1)
    })
  })

  describe('stackScrollContentStyle', () => {
    it('grows scroll content and clears the task FAB', () => {
      expect(pick(stackScrollContentStyle, ['flexGrow', 'paddingBottom'])).toEqual({
        flexGrow: 1,
        paddingBottom: taskFabTokens.listClearance,
      })
    })
  })

  describe('STACK_BACK_BUTTON_A11Y', () => {
    it('marks Catch Up and Habits stack Back as a button', () => {
      expect(STACK_BACK_BUTTON_A11Y).toEqual({
        accessibilityRole: 'button',
        accessibilityLabel: 'Back',
      })
    })
  })
})
