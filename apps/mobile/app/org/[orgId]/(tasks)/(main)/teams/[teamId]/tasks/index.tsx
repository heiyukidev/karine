import BucketedTaskView from '@/components/tasks/BucketedTaskView'
import TaskListSurfaceLayout from '@/components/tasks/TaskListSurfaceLayout'
import { colors } from '@/lib/design-tokens'
import { useSetTaskFormSheetDefaults } from '@/components/tasks/task-form-sheet'
import { useTaskListProjection } from '@/hooks/useTaskListProjection'
import { useTasksDrawerTitle } from '@/hooks/useTasksDrawerTitle'
import { useTeamById, useTeams } from '@/hooks/team'
import {
  useFocusEffect,
  useRouter,
  type Href,
  useGlobalSearchParams,
  useLocalSearchParams,
  usePathname,
} from 'expo-router'
import { useCallback } from 'react'
import { ActivityIndicator, SafeAreaView, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { TASKS_HAVE_NOT_LOADED } from '@/logic/offlineOrgOpen'
import { applyTasksTabOrgEntry, resolveInboxTeamIdForOrg } from '@/logic/orgEntry'
import { resolvedRouteParam } from '@/logic/routeParams'
import { resolveTaskListSurface } from '@/logic/taskListSurface'
import { resolveTasksScreenTitle } from '@/logic/tasksDrawerTitle'

const Tasks = () => {
  const router = useRouter()
  const pathname = usePathname()
  const { teamId: rawTeamId } = useLocalSearchParams<{ teamId: string }>()
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId: string }>()
  const teamId = resolvedRouteParam(rawTeamId)
  const orgId = resolvedRouteParam(rawOrgId)
  const { team } = useTeamById(teamId)
  const { teams, isLoading: teamsLoading } = useTeams()
  const inboxTeamId = resolveInboxTeamIdForOrg(teams, orgId)
  const screenTitle = resolveTasksScreenTitle({
    teamId,
    team,
    inboxTeamId,
    teamsLoading,
  })

  useTasksDrawerTitle(screenTitle)
  useSetTaskFormSheetDefaults({ teamId: teamId || undefined })

  useFocusEffect(
    useCallback(() => {
      applyTasksTabOrgEntry(
        {
          orgId,
          teams,
          teamsLoading,
          isScreenFocused: true,
          pathname,
          teamId,
        },
        {
          replaceRoute: (href) => {
            router.replace(href as Href)
          },
        },
      )
    }, [teamId, orgId, teams, teamsLoading, pathname, router]),
  )

  const surface = resolveTaskListSurface({ context: { type: 'team', teamId }, orgId })
  const { buckets, childrenMap, status } = useTaskListProjection(surface)

  if (!teamId || status === 'boot') {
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

export default Tasks
