import { Stack } from 'expo-router'
import { assign } from 'lodash'

import { TASKS_LIST_STACK_SCREEN_OPTIONS } from '@/components/navigation/TasksListStackLayout'
import { TASKS_DRAWER_INBOX_TITLE } from '@/logic/tasksDrawerTitle'

export default function TeamsLayout() {
  return <Stack screenOptions={assign({}, TASKS_LIST_STACK_SCREEN_OPTIONS, { title: TASKS_DRAWER_INBOX_TITLE })} />
}
