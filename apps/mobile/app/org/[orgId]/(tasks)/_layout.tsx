import { colors } from '@/lib/design-tokens'
import React from 'react'
import { View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { Stack } from 'expo-router'
import { TaskFormFab } from '@/components/tasks/task-form-sheet/task-form-fab'

export default function TasksGroupLayout() {
  return (
    <GestureHandlerRootView className="flex-1 bg-app">
      <View className="flex-1">
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.bgApp },
          }}
        >
          <Stack.Screen name="(main)" />
          <Stack.Screen
            name="review"
            options={{
              gestureEnabled: true,
              animation: 'slide_from_right',
            }}
          />
          <Stack.Screen
            name="habits/index"
            options={{
              gestureEnabled: true,
              animation: 'slide_from_right',
            }}
          />
          <Stack.Screen
            name="habits/[taskId]"
            options={{
              gestureEnabled: true,
              animation: 'slide_from_right',
            }}
          />
          <Stack.Screen
            name="task/[taskId]"
            options={{
              gestureEnabled: true,
              animation: 'slide_from_right',
            }}
          />
        </Stack>
        <TaskFormFab />
      </View>
    </GestureHandlerRootView>
  )
}
