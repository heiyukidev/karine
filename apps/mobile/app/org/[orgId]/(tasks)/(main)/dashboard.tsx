import React from 'react'
import { ActivityIndicator, SafeAreaView, View } from 'react-native'
import { useGlobalSearchParams, useLocalSearchParams } from 'expo-router'
import { castArray, find, head } from 'lodash'

import BucketedTaskView from '@/components/tasks/BucketedTaskView'
import TaskListSurfaceLayout from '@/components/tasks/TaskListSurfaceLayout'
import { Text } from '@/components/ui/text'
import { colors } from '@/lib/design-tokens'
import { useSetTaskFormSheetDefaults } from '@/components/tasks/task-form-sheet'
import { useTaskListProjection } from '@/hooks/useTaskListProjection'
import { useTasksDrawerTitle } from '@/hooks/useTasksDrawerTitle'
import { useDashboards } from '@/hooks/dashboards'
import { TASKS_HAVE_NOT_LOADED } from '@/logic/offlineOrgOpen'
import { resolveTaskListSurface } from '@/logic/taskListSurface'

export default function DashboardScreen() {
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId: string }>()
  const { filterId: rawFilterId } = useLocalSearchParams<{ filterId?: string }>()
  const orgId = head(castArray(rawOrgId)) ?? ''
  const filterId = head(castArray(rawFilterId))

  const { dashboards } = useDashboards(orgId)

  const selectedDashboard = filterId ? find(dashboards, (d) => d._id === filterId) : head(dashboards)

  const surface = resolveTaskListSurface({
    context: { type: 'dashboard', filterId: filterId ?? '' },
    orgId,
    dashboardTeamIds: selectedDashboard?.teamIds,
  })

  useSetTaskFormSheetDefaults({ hideFab: true })
  useTasksDrawerTitle(selectedDashboard?.name ?? 'Dashboard')

  const { buckets, childrenMap, status } = useTaskListProjection(surface)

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
      <BucketedTaskView buckets={buckets} childrenMap={childrenMap} />
    </TaskListSurfaceLayout>
  )
}
