import React, { useCallback, useState } from 'react'
import { ActivityIndicator, SafeAreaView, TouchableOpacity, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { useSettingsChrome } from '@/hooks/useSettingsChrome'
import { colors } from '@/lib/design-tokens'

/** A screen that needs the server, opened with no session: the org shell still shows the Device copy. */
export function SignedOutNotice({ message }: { message: string }) {
  const chrome = useSettingsChrome()
  const [isLeaving, setIsLeaving] = useState(false)

  const handleSignIn = useCallback(async () => {
    setIsLeaving(true)
    try {
      await chrome.signInAgain()
    } finally {
      setIsLeaving(false)
    }
  }, [chrome])

  return (
    <SafeAreaView className="flex-1 bg-app">
      <View className="flex-1 justify-center px-8">
        <Text className="text-primary text-base text-center mb-6">{message}</Text>
        <TouchableOpacity
          className="bg-active rounded-lg min-h-[52px] justify-center items-center"
          onPress={handleSignIn}
          disabled={isLeaving}
          activeOpacity={0.7}
          accessibilityLabel="Sign in"
          accessibilityRole="button"
        >
          {isLeaving ? (
            <ActivityIndicator size="small" color={colors.text} />
          ) : (
            <Text className="text-primary text-base font-semibold">Sign In</Text>
          )}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  )
}
