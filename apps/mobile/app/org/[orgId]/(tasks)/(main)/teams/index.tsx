import { colors } from '@/lib/design-tokens'
import { useTeams } from '@/hooks/team'
import { applyTasksTabOrgEntry, resolveInboxTeamIdForOrg } from '@/logic/orgEntry'
import { resolvedRouteParam } from '@/logic/routeParams'
import { useFocusEffect, useGlobalSearchParams, usePathname, useRouter, type Href } from 'expo-router'
import { isEmpty } from 'lodash'
import { useCallback } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

const resolveTeamsIndexMessage = ({
  orgId,
  teamsLoaded,
  teams,
  inboxTeamId,
}: {
  orgId: string
  teamsLoaded: boolean
  teams: unknown[]
  inboxTeamId: string | undefined
}): string | null => {
  if (!orgId) {
    return 'Organization not found.'
  }
  if (!teamsLoaded) {
    return null
  }
  if (isEmpty(teams)) {
    return 'No teams available.'
  }
  if (!inboxTeamId) {
    return 'Inbox not found for this organization.'
  }
  return null
}

export default function TeamsIndexRedirect() {
  const router = useRouter()
  const pathname = usePathname()
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId: string }>()
  const orgId = resolvedRouteParam(rawOrgId)
  const { teams, isLoading } = useTeams()
  const teamsLoaded = !isLoading
  const inboxTeamId = orgId && teamsLoaded ? resolveInboxTeamIdForOrg(teams, orgId) : undefined

  useFocusEffect(
    useCallback(() => {
      applyTasksTabOrgEntry(
        {
          orgId,
          teams,
          teamsLoading: isLoading,
          isScreenFocused: true,
          pathname,
          teamId: '',
        },
        {
          replaceRoute: (href) => {
            router.replace(href as Href)
          },
        },
      )
    }, [orgId, teams, isLoading, pathname, router]),
  )

  const message = resolveTeamsIndexMessage({ orgId, teamsLoaded, teams, inboxTeamId })

  return (
    <SafeAreaView className="flex-1 bg-app">
      <View className="flex-1 items-center justify-center px-6">
        {message ? (
          <Text className="text-base text-secondary text-center">{message}</Text>
        ) : (
          <ActivityIndicator color={colors.accent} />
        )}
      </View>
    </SafeAreaView>
  )
}
