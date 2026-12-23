import { colors } from '@/lib/design-tokens'
import { radius } from '@karine/design-tokens'
import React, { useEffect, useState } from 'react'
import { StyleSheet, Text as RNText, View } from 'react-native'

const TOAST_DURATION_MS = 2200

type ToastMessage = { id: number; text: string }

let publishToast: ((message: ToastMessage) => void) | null = null
let lastToastId = 0

export const showToast = (text: string) => {
  lastToastId += 1
  publishToast?.({ id: lastToastId, text })
}

export function ToastHost() {
  const [message, setMessage] = useState<ToastMessage | null>(null)

  useEffect(() => {
    publishToast = setMessage
    return () => {
      publishToast = null
    }
  }, [])

  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(null), TOAST_DURATION_MS)
    return () => clearTimeout(timer)
  }, [message])

  if (!message) return null

  return (
    <View pointerEvents="none" style={styles.host}>
      <View style={styles.toast} accessibilityLiveRegion="polite" accessibilityRole="alert">
        <RNText style={styles.text}>{message.text}</RNText>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 96,
    alignItems: 'center',
    paddingHorizontal: 16,
    zIndex: 100,
  },
  toast: {
    maxWidth: '100%',
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.bgOverlay,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  text: {
    color: colors.text,
    fontSize: 16,
    lineHeight: 22,
  },
})
