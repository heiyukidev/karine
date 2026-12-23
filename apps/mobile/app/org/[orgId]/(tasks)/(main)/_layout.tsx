import { navigationHeaderOptions } from '@/lib/design-tokens'
import React from 'react'
import { View } from 'react-native'
import { Drawer } from 'expo-router/drawer'
import { ContextualSidebar } from '@/components/sidebar/ContextualSidebar'
import { DrawerMenuButton } from '@/components/navigation/DrawerMenuButton'
import { ReviewBellButton } from '@/components/navigation/ReviewBellButton'
import { TASKS_DRAWER_INBOX_TITLE } from '@/logic/tasksDrawerTitle'

export default function TasksDrawerLayout() {
  return (
    <View className="flex-1 bg-app">
      <Drawer
        defaultStatus="closed"
        screenOptions={{
          ...navigationHeaderOptions,
          headerLeft: () => <DrawerMenuButton />,
          headerRight: () => <ReviewBellButton />,
        }}
        drawerContent={(props) => <ContextualSidebar onCloseSidebar={() => props.navigation.closeDrawer()} />}
      >
        <Drawer.Screen name="teams" options={{ title: TASKS_DRAWER_INBOX_TITLE }} />
        <Drawer.Screen name="tasks" options={{ title: 'Tasks' }} />
        <Drawer.Screen name="dashboard" options={{ title: 'Dashboard' }} />
        <Drawer.Screen
          name="manage"
          options={{
            headerShown: false,
            drawerItemStyle: { display: 'none' },
          }}
        />
      </Drawer>
    </View>
  )
}
