import { Stack } from 'expo-router'

import { TASKS_LIST_STACK_SCREEN_OPTIONS } from '@/components/navigation/TasksListStackLayout'

export default function OrgTasksLayout() {
  return <Stack screenOptions={TASKS_LIST_STACK_SCREEN_OPTIONS} />
}
