import React from 'react'
import { ActivityIndicator, SafeAreaView, View } from 'react-native'
import { useGlobalSearchParams } from 'expo-router'
import { castArray, find, head } from 'lodash'

import BucketedTaskView from '@/components/tasks/BucketedTaskView'
import TaskListSurfaceLayout from '@/components/tasks/TaskListSurfaceLayout'
import { Text } from '@/components/ui/text'
import { colors } from '@/lib/design-tokens'
import { useTaskListProjection } from '@/hooks/useTaskListProjection'
import { useTasksDrawerTitle } from '@/hooks/useTasksDrawerTitle'
import { useTags } from '@/hooks/tags'
import { TASKS_HAVE_NOT_LOADED } from '@/logic/offlineOrgOpen'
import { resolveTaskListSurface } from '@/logic/taskListSurface'

export default function TagScreen() {
  const { orgId: rawOrgId, tagId: rawTagId } = useGlobalSearchParams<{
    orgId: string
    tagId: string
  }>()
  const orgId = head(castArray(rawOrgId)) ?? ''
  const tagId = head(castArray(rawTagId)) ?? ''

  const { tags } = useTags()
  const tag = find(tags, (t) => t._id === tagId)

  const surface = resolveTaskListSurface({ context: { type: 'tag', tagId }, orgId })
  useTasksDrawerTitle(tag?.title ?? 'Tag')

  const { buckets, childrenMap, status } = useTaskListProjection(surface)

  if (!tagId || status === 'boot') {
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
      <BucketedTaskView buckets={buckets} childrenMap={childrenMap} emptyMessage={surface.emptyMessage} />
    </TaskListSurfaceLayout>
  )
}
