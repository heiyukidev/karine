import React from 'react'
import { Pressable, Text, View } from 'react-native'
import { buildCatchUpActionAccessibilityProps } from '@karine/task-logic/catch-up-chrome'

interface Props {
  label: string
  disabled: boolean
  icon: React.ReactNode
  onPress: () => void
}

export function CatchUpStackActionButton({ label, disabled, icon, onPress }: Props) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      {...buildCatchUpActionAccessibilityProps(label, disabled)}
      className={`bg-selected rounded-lg py-3 px-1 items-center min-h-[72px] flex-1 min-w-[72px] ${disabled ? 'opacity-50' : ''}`}
    >
      <View pointerEvents="none" className="items-center self-stretch">
        {icon}
        <Text
          className="text-sm text-primary mt-1 text-center"
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          textBreakStrategy="simple"
        >
          {label}
        </Text>
      </View>
    </Pressable>
  )
}
