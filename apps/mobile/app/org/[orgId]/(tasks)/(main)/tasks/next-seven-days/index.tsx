import React from 'react'
import { ActivityIndicator, SafeAreaView, View } from 'react-native'
import { useGlobalSearchParams } from 'expo-router'
import { castArray, head } from 'lodash'

import FlatTaskView from '@/components/tasks/FlatTaskView'
import TaskListSurfaceLayout from '@/components/tasks/TaskListSurfaceLayout'
import { Text } from '@/components/ui/text'
import { colors } from '@/lib/design-tokens'
import { useSetTaskFormSheetDefaults } from '@/components/tasks/task-form-sheet'
import { useTaskListProjection } from '@/hooks/useTaskListProjection'
import { useTasksDrawerTitle } from '@/hooks/useTasksDrawerTitle'
import { TASKS_HAVE_NOT_LOADED } from '@/logic/offlineOrgOpen'
import { resolveTaskListSurface } from '@/logic/taskListSurface'

export default function NextSevenDaysScreen() {
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId: string }>()
  const orgId = head(castArray(rawOrgId)) ?? ''
  const surface = resolveTaskListSurface({ context: { type: 'next7Days' }, orgId })
  useTasksDrawerTitle(surface.title ?? 'Next 7 days')
  useSetTaskFormSheetDefaults({})

  const { rootTasks, childrenMap, status } = useTaskListProjection(surface)

  if (status === 'boot') {
    return (
      <SafeAreaView className="flex-1 bg-app">
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.accent} />
        </View>
      </SafeAreaView>
    )
  }

  if (status === 'not-loaded') {
    return (
      <TaskListSurfaceLayout>
        <Text className="text-secondary text-base mt-8 text-center leading-relaxed">{TASKS_HAVE_NOT_LOADED}</Text>
      </TaskListSurfaceLayout>
    )
  }

  return (
    <TaskListSurfaceLayout>
      <FlatTaskView tasks={rootTasks} childrenMap={childrenMap} emptyMessage={surface.emptyMessage} />
    </TaskListSurfaceLayout>
  )
}
