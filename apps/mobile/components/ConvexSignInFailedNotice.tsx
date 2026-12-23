import React, { useCallback, useState } from 'react'
import { View } from 'react-native'
import { useAuth } from '@clerk/clerk-expo'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { useConvexSignIn } from '@/components/ConvexSignInProvider'
import { getDeviceCopy } from '@/logic/deviceCopy.expo'
import { signOutAfterConvexSignInFailed } from '@/logic/convexTokenRetry'

/** Clerk is signed in but Convex settled on signed out, most often after a flaky network: Retry keeps the session. */
export function ConvexSignInFailedNotice() {
  const { signOut } = useAuth()
  const convexSignIn = useConvexSignIn()
  const [isSigningOut, setIsSigningOut] = useState(false)

  // Clerk only: Convex is signed out here, so no query or mutation can run.
  const handleSignOut = useCallback(async () => {
    setIsSigningOut(true)
    try {
      await signOutAfterConvexSignInFailed({
        endDeviceSession: () => getDeviceCopy().session.signOut(),
        clerkSignOut: () => signOut(),
      })
    } finally {
      setIsSigningOut(false)
    }
  }, [signOut])

  return (
    <View className="flex items-center justify-center h-full bg-app px-6">
      <Text className="text-secondary text-base text-center leading-relaxed">
        Your workspace couldn't load. Check your connection and try again.
      </Text>
      <View className="mt-4">
        <Button variant="default" onPress={convexSignIn.retry}>
          <Text>Retry</Text>
        </Button>
        <Button
          variant="ghost"
          className="mt-2"
          onPress={handleSignOut}
          disabled={isSigningOut}
          accessibilityLabel="Sign out"
          accessibilityRole="button"
        >
          <Text>Sign out</Text>
        </Button>
      </View>
    </View>
  )
}
