import { colors } from '@/lib/design-tokens'
import { stackScreenRootStyle } from '@/components/navigation/stackChrome'
import { UnifiedTaskFormEdit } from '@/components/tasks/task-form-sheet/edit-form'
import { resolveInboxTeamForOrg } from '@/logic/orgEntry'
import { getTaskListRoute } from '@/logic/routes'
import type { TaskEditLeaveBeforeRemoveEvent } from '@karine/task-logic/persist'
import { useTeams } from '@/hooks/team'
import { useShareStateForTask } from '@/hooks/taskSharing'
import { useTask, useUnarchiveScope } from '@/hooks/tasks'
import { useMe } from '@/hooks/auth'
import { useGlobalSearchParams, useNavigation, useRouter, type Href } from 'expo-router'
import { castArray, get, head } from 'lodash'
import React, { useCallback, useMemo } from 'react'
import { ActivityIndicator, Alert, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

export default function TaskEditScreen() {
  const router = useRouter()
  const navigation = useNavigation()
  const { orgId: rawOrgId, taskId: rawTaskId } = useGlobalSearchParams<{ orgId: string; taskId: string }>()
  const orgId = head(castArray(rawOrgId)) ?? ''
  const taskId = head(castArray(rawTaskId)) ?? ''
  const { teams } = useTeams()

  const { shareState, status: shareStateStatus } = useShareStateForTask(taskId)
  const shareQuery = useMemo(() => ({ shareState, status: shareStateStatus }), [shareState, shareStateStatus])
  const { formRow, seriesHead, isLoadingTaskById } = useTask(taskId)
  const me = useMe()
  const unarchiveScope = useUnarchiveScope(taskId)

  const navigateAway = useCallback(() => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    const inboxTeam = orgId ? resolveInboxTeamForOrg(teams, orgId) : undefined
    const fallback = inboxTeam ? getTaskListRoute(orgId, { type: 'team', teamId: inboxTeam._id }) : null
    if (fallback) {
      router.replace(fallback as Href)
      return
    }
    router.replace('/' as Href)
  }, [orgId, router, teams])

  const subscribeBeforeRemove = useCallback(
    (handler: (event: TaskEditLeaveBeforeRemoveEvent) => void) =>
      navigation.addListener('beforeRemove', (event) => {
        handler({
          actionType: get(event, ['data', 'action', 'type']),
          preventDefault: () => event.preventDefault(),
          resume: () => navigation.dispatch(event.data.action),
        })
      }),
    [navigation],
  )

  const resolvedTaskId = taskId

  return (
    <View style={stackScreenRootStyle}>
      <SafeAreaView style={stackScreenRootStyle} className="flex-1 bg-app">
        {resolvedTaskId ? (
          <UnifiedTaskFormEdit
            key={`edit-${resolvedTaskId}`}
            taskId={resolvedTaskId}
            loaded={{ formRow, seriesHead }}
            isLoadingTaskById={isLoadingTaskById}
            shareQuery={shareQuery}
            currentUserId={me?._id}
            unarchiveScope={unarchiveScope}
            navigateAway={navigateAway}
            presentAlert={Alert.alert}
            subscribeBeforeRemove={subscribeBeforeRemove}
          />
        ) : (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color={colors.accent} />
          </View>
        )}
      </SafeAreaView>
    </View>
  )
}
