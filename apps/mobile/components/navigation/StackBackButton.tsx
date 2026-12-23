import { colors } from '@/lib/design-tokens'
import { STACK_BACK_BUTTON_A11Y } from '@/components/navigation/stackChrome'
import { ArrowLeft } from 'lucide-react-native'
import React from 'react'
import { Pressable } from 'react-native'

export function StackBackButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} className="min-h-11 min-w-11 justify-center" {...STACK_BACK_BUTTON_A11Y}>
      <ArrowLeft size={24} color={colors.text} />
    </Pressable>
  )
}
