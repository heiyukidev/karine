import { colors } from '@/lib/design-tokens'
import React from 'react'
import { View, Text } from 'react-native'
import { CircleCheck } from 'lucide-react-native'
import { catchUpScreenBodyStyle, catchUpTitleTextStyle } from '@/components/catch-up/styles'

export default function ReviewEmptyState({ message }: { message: string }) {
  return (
    <View style={catchUpScreenBodyStyle} className="items-center justify-center py-16 px-8">
      <CircleCheck size={48} color={colors.accent} />
      <Text className="text-base text-center mt-4" style={catchUpTitleTextStyle}>
        {message}
      </Text>
    </View>
  )
}
