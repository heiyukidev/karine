import { navigationHeaderOptions } from '@/lib/design-tokens'
import { Stack } from 'expo-router'
import { DrawerMenuButton } from '@/components/navigation/DrawerMenuButton'

export default function ManageLayout() {
  return (
    <Stack
      screenOptions={{
        ...navigationHeaderOptions,
        headerLeft: () => <DrawerMenuButton />,
      }}
    />
  )
}
