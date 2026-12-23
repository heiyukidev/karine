import React from 'react'
import { Tabs } from 'expo-router'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { TaskFormSheetProvider } from '@/components/tasks/task-form-sheet'
import { OrgChromeTabBar } from '@/components/navigation/OrgChromeTabJumper'
import { useDeviceUserId } from '@/hooks/auth'
import { useInboxFirstResume } from '@/hooks/useInboxFirstResume'
import { useOrgLoad } from '@/hooks/liveLoad'
import { usePendingWritePulse } from '@/hooks/usePendingWritePulse'
import { useNotificationNavigation } from '@/hooks/useNotificationNavigation'
import { useTasksTabInboxFocus } from '@/hooks/useTasksTabInboxFocus'

function OrgEntryResumeHost() {
  useInboxFirstResume()
  return null
}

function PendingWritePulseHost() {
  const userId = useDeviceUserId()
  usePendingWritePulse({ userId })
  return null
}

function OrgLoadHost() {
  useOrgLoad()
  return null
}

export default function OrgLayout() {
  const tasksTabListeners = useTasksTabInboxFocus()
  useNotificationNavigation()

  return (
    <GestureHandlerRootView className="flex-1">
      <TaskFormSheetProvider>
        <OrgEntryResumeHost />
        <PendingWritePulseHost />
        <OrgLoadHost />
        <Tabs
          initialRouteName="(tasks)"
          tabBar={(props) => <OrgChromeTabBar {...props} />}
          screenOptions={{ headerShown: false }}
        >
          <Tabs.Screen name="(tasks)" listeners={tasksTabListeners} />
          <Tabs.Screen name="settings" />
          <Tabs.Screen name="pomodoro" options={{ href: null }} />
        </Tabs>
      </TaskFormSheetProvider>
    </GestureHandlerRootView>
  )
}
