import '../global.css'
import '@/lib/notification-action-handler'
import { ClerkProvider, ClerkLoaded } from '@clerk/clerk-expo'
import { resourceCache } from '@clerk/clerk-expo/resource-cache'
import { PostHogProvider } from 'posthog-react-native'
import { tokenCache } from '@/lib/tokenCache'
import { Theme, ThemeProvider, DarkTheme, DefaultTheme } from '@react-navigation/native'
import { useColorScheme } from '@/lib/useColorScheme'
import { NAV_THEME } from '~/lib/constants'
import { Platform, View } from 'react-native'
import React, { useEffect, useState } from 'react'
import { Slot } from 'expo-router'
import { PortalHost } from '@rn-primitives/portal'
import { useExpoPushToken } from '@/hooks/expo-notifications'
import { AppErrorBoundary } from '@/components/AppErrorBoundary'
import { ConvexSignInProvider } from '@/components/ConvexSignInProvider'
import { PostHogIdentify } from '@/components/PostHogIdentify'
import { ToastHost } from '@/components/ui/toast'
import { ImageViewerOverlay } from '@/components/imageViewer/ImageViewerOverlay'
import { prepareDeviceCopy } from '@/logic/deviceCopy.expo'

const LIGHT_THEME: Theme = {
  ...DefaultTheme,
  colors: NAV_THEME.light,
}
const DARK_THEME: Theme = {
  ...DarkTheme,
  colors: NAV_THEME.dark,
}

const clerkKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY
const posthogKey = process.env.EXPO_PUBLIC_POSTHOG_KEY

if (!clerkKey) {
  throw new Error('Missing EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY environment variable')
}

const PushTokenRegistration = () => {
  useExpoPushToken()
  return null
}

/** Web reads the Device copy through a worker that must load before the first sync read. */
const useDeviceCopyReady = (): boolean => {
  const [ready, setReady] = useState(Platform.OS !== 'web')
  useEffect(() => {
    if (ready) return
    // On failure the Device copy opens its database synchronously, as it would without the warm-up.
    void prepareDeviceCopy()
      .catch((err) => console.warn('Device copy warm-up failed:', err))
      .then(() => setReady(true))
  }, [ready])
  return ready
}

export default function RootLayout() {
  const { isDarkColorScheme } = useColorScheme()
  const theme = isDarkColorScheme ? DARK_THEME : LIGHT_THEME
  const deviceCopyReady = useDeviceCopyReady()

  if (!deviceCopyReady) {
    return <View className="h-full bg-app" />
  }

  const convexApp = (
    <ConvexSignInProvider>
      {posthogKey ? <PostHogIdentify /> : null}
      <PushTokenRegistration />
      <ThemeProvider value={theme}>
        <View className="h-full bg-app">
          {/* A render throw below here (e.g. a Convex query error) must become a recoverable screen, not a release-build crash. */}
          <AppErrorBoundary>
            <Slot />
          </AppErrorBoundary>
        </View>
        <PortalHost />
        <ToastHost />
        <ImageViewerOverlay />
      </ThemeProvider>
    </ConvexSignInProvider>
  )

  return (
    <ClerkProvider publishableKey={clerkKey} tokenCache={tokenCache} __experimental_resourceCache={resourceCache}>
      <ClerkLoaded>
        {posthogKey ? (
          <PostHogProvider
            apiKey={posthogKey}
            options={{
              // EU PostHog ingest — not p.karine.invalid
              host: 'https://eu.i.posthog.com',
              enableSessionReplay: false,
              captureAppLifecycleEvents: false,
            }}
            autocapture={false}
          >
            {convexApp}
          </PostHogProvider>
        ) : (
          convexApp
        )}
      </ClerkLoaded>
    </ClerkProvider>
  )
}
