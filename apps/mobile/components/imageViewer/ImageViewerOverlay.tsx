import { useImageViewerOverlay } from '@/hooks/useImageViewerOverlay'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { ImageViewerTaskExportFooter } from '@/components/imageViewer/ImageViewerTaskExportFooter'
import { Text } from '@/components/ui/text'
import { colors } from '@/lib/design-tokens'
import { withAlpha } from '@karine/design-tokens'
import { Image } from 'expo-image'
import React, { useCallback, useEffect, useState } from 'react'
import { BackHandler, Dimensions, Pressable, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

const SCREEN = Dimensions.get('window')
const SWIPE_DISMISS_THRESHOLD = 96
const SWIPE_PAGE_THRESHOLD = 56
const ZOOM_SCALE = 2

export function ImageViewerOverlay() {
  const { chrome, view } = useImageViewerOverlay()
  const reducedMotion = useReducedMotion()
  const insets = useSafeAreaInsets()
  const [isZoomed, setIsZoomed] = useState(false)
  const dismissOffsetY = useSharedValue(0)
  const backdropOpacity = useSharedValue(0)

  const dismiss = useCallback(() => {
    chrome.dismiss()
  }, [chrome])

  const toggleZoom = useCallback(() => {
    setIsZoomed((current) => {
      const next = !current
      chrome.setZoomed(next)
      return next
    })
  }, [chrome])

  useEffect(() => {
    if (!view.isOpen) {
      setIsZoomed(false)
      dismissOffsetY.value = 0
      backdropOpacity.value = 0
      return
    }
    setIsZoomed(false)
    chrome.setZoomed(false)
    backdropOpacity.value = 1
  }, [view.isOpen, dismissOffsetY, backdropOpacity, chrome])

  useEffect(() => {
    if (!view.isOpen) {
      return
    }
    setIsZoomed(false)
    chrome.setZoomed(false)
  }, [view.currentIndex, chrome, view.isOpen])

  useEffect(() => {
    if (!view.isOpen) {
      return
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      dismiss()
      return true
    })
    return () => sub.remove()
  }, [dismiss, view.isOpen])

  const finishDismiss = useCallback(() => {
    dismiss()
    dismissOffsetY.value = 0
  }, [dismiss, dismissOffsetY])

  const pageFromSwipe = useCallback(
    (direction: 'prev' | 'next') => {
      if (direction === 'prev') {
        chrome.pagePrev()
        return
      }
      chrome.pageNext()
    },
    [chrome],
  )

  const swipeDismissGesture = Gesture.Pan()
    .enabled(view.isOpen && !isZoomed)
    .activeOffsetY(12)
    .failOffsetX([-24, 24])
    .onUpdate((event) => {
      if (event.translationY > 0) {
        dismissOffsetY.value = event.translationY
        backdropOpacity.value = Math.max(0, 1 - event.translationY / SCREEN.height)
      }
    })
    .onEnd((event) => {
      if (event.translationY > SWIPE_DISMISS_THRESHOLD) {
        if (reducedMotion) {
          runOnJS(finishDismiss)()
          return
        }
        dismissOffsetY.value = withTiming(SCREEN.height, { duration: 120 }, (finished) => {
          if (finished) {
            runOnJS(finishDismiss)()
          }
        })
        backdropOpacity.value = withTiming(0, { duration: 120 })
        return
      }
      dismissOffsetY.value = withTiming(0, { duration: reducedMotion ? 0 : 120 })
      backdropOpacity.value = withTiming(1, { duration: reducedMotion ? 0 : 120 })
    })

  const pageGesture = Gesture.Pan()
    .enabled(view.isOpen && !isZoomed && view.imageCount > 1)
    .activeOffsetX([-16, 16])
    .failOffsetY([-24, 24])
    .onEnd((event) => {
      if (event.translationX <= -SWIPE_PAGE_THRESHOLD) {
        runOnJS(pageFromSwipe)('next')
        return
      }
      if (event.translationX >= SWIPE_PAGE_THRESHOLD) {
        runOnJS(pageFromSwipe)('prev')
      }
    })

  const doubleTapGesture = Gesture.Tap()
    .numberOfTaps(2)
    .enabled(view.isOpen)
    .onEnd(() => {
      runOnJS(toggleZoom)()
    })

  const imageGestures = Gesture.Simultaneous(doubleTapGesture, pageGesture)

  const overlayAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dismissOffsetY.value }],
  }))

  const backdropAnimatedStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }))

  if (!view.isOpen) {
    return null
  }

  return (
    <GestureHandlerRootView style={StyleSheet.absoluteFillObject} pointerEvents="box-none">
      <View pointerEvents="box-none" style={[StyleSheet.absoluteFillObject, styles.root]} accessibilityViewIsModal>
        <Animated.View pointerEvents="auto" style={[styles.backdrop, backdropAnimatedStyle]}>
          <Pressable accessibilityLabel="Close image viewer" onPress={dismiss} style={StyleSheet.absoluteFillObject} />
        </Animated.View>

        <GestureDetector gesture={swipeDismissGesture}>
          <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFillObject, overlayAnimatedStyle]}>
            <View pointerEvents="box-none" style={[styles.header, { paddingTop: Math.max(insets.top, 12) }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={dismiss}
                style={styles.closeButton}
              >
                <Text className="text-base font-medium text-primary">Close</Text>
              </Pressable>

              {view.showCountHint ? (
                <View style={styles.countHint}>
                  <Text className="text-sm text-primary">
                    {view.currentIndex + 1} / {view.imageCount}
                  </Text>
                </View>
              ) : (
                <View style={styles.headerSpacer} />
              )}
            </View>

            <View pointerEvents="box-none" style={styles.imageStage}>
              {view.showPrevChevron ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous image"
                  onPress={() => chrome.pagePrev()}
                  style={[styles.chevronButton, styles.chevronLeft]}
                >
                  <Text className="text-3xl text-primary">‹</Text>
                </Pressable>
              ) : null}

              <GestureDetector gesture={imageGestures}>
                <View style={styles.imageFrame}>
                  {view.currentImage ? (
                    <Image
                      key={view.currentImage.id}
                      source={{ uri: view.currentImage.url }}
                      accessibilityLabel={view.currentImage.alt ?? 'Image'}
                      contentFit="contain"
                      style={[styles.image, isZoomed ? styles.imageZoomed : null]}
                    />
                  ) : null}
                </View>
              </GestureDetector>

              {view.showNextChevron ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Next image"
                  onPress={() => chrome.pageNext()}
                  style={[styles.chevronButton, styles.chevronRight]}
                >
                  <Text className="text-3xl text-primary">›</Text>
                </Pressable>
              ) : null}
            </View>

            {view.showSave || view.showShare ? (
              <ImageViewerTaskExportFooter
                showSave={view.showSave}
                showShare={view.showShare}
                bottomInset={insets.bottom}
              />
            ) : null}
          </Animated.View>
        </GestureDetector>
      </View>
    </GestureHandlerRootView>
  )
}

const styles = StyleSheet.create({
  root: {
    zIndex: 100,
    elevation: 100,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: withAlpha(colors.scrim, 0.85) as string,
  },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  closeButton: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: withAlpha(colors.scrim, 0.5) as string,
    paddingHorizontal: 16,
  },
  countHint: {
    borderRadius: 999,
    backgroundColor: withAlpha(colors.scrim, 0.5) as string,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  headerSpacer: {
    minWidth: 72,
  },
  imageStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingTop: 72,
    paddingBottom: 24,
  },
  imageFrame: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
    maxHeight: SCREEN.height * 0.72,
  },
  imageZoomed: {
    transform: [{ scale: ZOOM_SCALE }],
  },
  chevronButton: {
    position: 'absolute',
    top: '50%',
    marginTop: -22,
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: withAlpha(colors.scrim, 0.5) as string,
    zIndex: 2,
  },
  chevronLeft: {
    left: 8,
  },
  chevronRight: {
    right: 8,
  },
})
