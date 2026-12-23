import React, { createContext, useCallback, useContext, useMemo, useRef } from 'react'
import { ScrollView, View, type ScrollViewProps } from 'react-native'

const REVEAL_MARGIN = 16

type Reveal = (target: View | null) => void

// React Native ships getInnerViewRef on ScrollView, but its TypeScript types only declare getInnerViewNode.
type ScrollViewWithInnerRef = ScrollView & { getInnerViewRef?: () => View | null }

const RevealContext = createContext<Reveal | null>(null)

/** A ScrollView whose children can ask to be scrolled fully into view, such as an inline date picker. */
export function RevealScrollView({ children, onLayout, onScroll, ...props }: ScrollViewProps) {
  const scrollRef = useRef<ScrollViewWithInnerRef>(null)
  const viewportHeight = useRef(0)
  const offsetY = useRef(0)

  const reveal = useCallback<Reveal>((target) => {
    const scroll = scrollRef.current
    const content = scroll?.getInnerViewRef?.()
    if (!target || !scroll || !content || viewportHeight.current === 0) return
    target.measureLayout(content, (_x, y, _width, height) => {
      const bottom = y + height + REVEAL_MARGIN
      if (bottom <= offsetY.current + viewportHeight.current) return
      scroll.scrollTo({ y: Math.max(0, Math.min(y, bottom - viewportHeight.current)), animated: true })
    })
  }, [])

  return (
    <RevealContext.Provider value={reveal}>
      <ScrollView
        {...props}
        ref={scrollRef}
        scrollEventThrottle={16}
        onLayout={(event) => {
          viewportHeight.current = event.nativeEvent.layout.height
          onLayout?.(event)
        }}
        onScroll={(event) => {
          offsetY.current = event.nativeEvent.contentOffset.y
          onScroll?.(event)
        }}
      >
        {children}
      </ScrollView>
    </RevealContext.Provider>
  )
}

/** Ref and onLayout for a View that scrolls itself fully into view inside a RevealScrollView whenever it lays out. */
export function useRevealOnLayout() {
  const reveal = useContext(RevealContext)
  const ref = useRef<View>(null)
  const onLayout = useCallback(() => reveal?.(ref.current), [reveal])
  return useMemo(() => ({ ref, onLayout }), [onLayout])
}
