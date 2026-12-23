import { useReducedMotion } from '@/hooks/useReducedMotion'
import { colors } from '@/lib/design-tokens'
import { radius } from '@karine/design-tokens'
import React, { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { BackHandler, Dimensions, Pressable, StyleSheet, View, type ViewStyle } from 'react-native'
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

const OPEN_MS = 120
const CLOSE_MS = 100
const SCREEN_HEIGHT = Dimensions.get('window').height

type SlideUpPanelProps = {
  visible: boolean
  onDismiss: () => void
  children: ReactNode
  heightFraction?: number
  panelHeight?: number
  bottomOffset?: number
  /** Uncovered strip at the bottom so sibling UI (e.g. org tab bar) stays hittable. */
  bottomClearance?: number
  zIndex?: number
  panelStyle?: ViewStyle
  testID?: string
}

export function SlideUpPanel({
  visible,
  onDismiss,
  children,
  heightFraction = 0.77,
  panelHeight: panelHeightProp,
  bottomOffset = 0,
  bottomClearance = 0,
  zIndex = 40,
  panelStyle,
  testID,
}: SlideUpPanelProps) {
  const reducedMotion = useReducedMotion()
  const { bottom: bottomInset } = useSafeAreaInsets()
  const panelHeight = panelHeightProp ?? SCREEN_HEIGHT * heightFraction
  const panelPaddingBottom = bottomOffset > 0 ? 12 : Math.max(bottomInset, 12)
  const translateY = useSharedValue(SCREEN_HEIGHT)
  const backdropOpacity = useSharedValue(0)
  const wasVisibleRef = useRef(false)
  const closingNotifiedRef = useRef(false)
  const onDismissRef = useRef(onDismiss)
  onDismissRef.current = onDismiss

  const notifyDismissComplete = useCallback(() => {
    onDismissRef.current()
  }, [])

  const animateClose = useCallback(
    (notify: boolean) => {
      if (reducedMotion) {
        translateY.value = SCREEN_HEIGHT
        backdropOpacity.value = 0
        if (notify) notifyDismissComplete()
        return
      }
      translateY.value = withTiming(SCREEN_HEIGHT, { duration: CLOSE_MS, easing: Easing.in(Easing.cubic) })
      backdropOpacity.value = withTiming(0, { duration: CLOSE_MS, easing: Easing.in(Easing.cubic) }, (finished) => {
        if (finished && notify) runOnJS(notifyDismissComplete)()
      })
    },
    [reducedMotion, translateY, backdropOpacity, notifyDismissComplete],
  )

  useEffect(() => {
    if (visible) {
      wasVisibleRef.current = true
      closingNotifiedRef.current = false
      if (reducedMotion) {
        translateY.value = 0
        backdropOpacity.value = 1
      } else {
        translateY.value = withTiming(0, { duration: OPEN_MS, easing: Easing.out(Easing.cubic) })
        backdropOpacity.value = withTiming(1, { duration: OPEN_MS, easing: Easing.out(Easing.cubic) })
      }
      return
    }
    if (!wasVisibleRef.current || closingNotifiedRef.current) return
    closingNotifiedRef.current = true
    wasVisibleRef.current = false
    animateClose(true)
  }, [visible, reducedMotion, translateY, backdropOpacity, animateClose])

  useEffect(() => {
    if (!visible) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      animateClose(true)
      return true
    })
    return () => sub.remove()
  }, [visible, animateClose])

  const panelAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }))

  const backdropAnimatedStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }))

  return (
    <View
      pointerEvents={visible ? 'box-none' : 'none'}
      style={[StyleSheet.absoluteFillObject, { zIndex }]}
      accessibilityViewIsModal={visible}
    >
      <Animated.View
        pointerEvents={visible ? 'auto' : 'none'}
        style={[styles.backdrop, { bottom: bottomClearance }, backdropAnimatedStyle]}
      >
        <Pressable
          accessibilityLabel="Dismiss"
          disabled={!visible}
          onPress={() => animateClose(true)}
          style={StyleSheet.absoluteFillObject}
        />
      </Animated.View>
      <Animated.View
        testID={testID}
        style={[
          styles.panel,
          {
            height: panelHeight,
            bottom: bottomOffset + bottomClearance,
            paddingBottom: panelPaddingBottom,
          },
          panelAnimatedStyle,
          panelStyle,
        ]}
      >
        {children}
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.backdropScrim,
  },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.bgApp,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
    flex: 0,
  },
})
