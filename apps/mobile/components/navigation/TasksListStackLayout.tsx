import { Stack } from 'expo-router'
import { assign } from 'lodash'
import { TASKS_DRAWER_INBOX_TITLE } from '@/logic/tasksDrawerTitle'

export const TASKS_LIST_STACK_SCREEN_OPTIONS = {
  headerShown: false,
} as const

export const TASK_DEEP_LINK_SCREEN_OPTIONS = {
  headerShown: false,
  gestureEnabled: true,
  fullScreenGestureEnabled: true,
  headerBackButtonMenuEnabled: false,
} as const

export const TEAM_TASKS_LIST_STACK_SCREEN_OPTIONS = assign({}, TASKS_LIST_STACK_SCREEN_OPTIONS, {
  gestureEnabled: true,
  title: TASKS_DRAWER_INBOX_TITLE,
})

type TasksListStackLayoutProps = {
  variant?: 'default' | 'teamTasks'
}

export default function TasksListStackLayout({ variant = 'default' }: TasksListStackLayoutProps) {
  const screenOptions = variant === 'teamTasks' ? TEAM_TASKS_LIST_STACK_SCREEN_OPTIONS : TASKS_LIST_STACK_SCREEN_OPTIONS

  return (
    <Stack screenOptions={screenOptions}>
      <Stack.Screen name="index" options={variant === 'teamTasks' ? { title: TASKS_DRAWER_INBOX_TITLE } : undefined} />
      <Stack.Screen name="[taskId]" options={TASK_DEEP_LINK_SCREEN_OPTIONS} />
    </Stack>
  )
}
