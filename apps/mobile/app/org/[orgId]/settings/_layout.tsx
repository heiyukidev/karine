import { navigationHeaderOptions } from '@/lib/design-tokens'
import { Stack } from 'expo-router'

export default function SettingsLayout() {
  return (
    <Stack
      screenOptions={{
        ...navigationHeaderOptions,
        headerShown: false,
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="contacts" />
    </Stack>
  )
}
