import { useCallback, useMemo } from 'react'
import { useGlobalSearchParams, usePathname, useRouter, type Href } from 'expo-router'
import { castArray, head } from 'lodash'
import { useTeams } from '@/hooks/team'
import { applyTasksTabOrgEntry } from '@/logic/orgEntry'

export const useTasksTabInboxFocus = () => {
  const router = useRouter()
  const pathname = usePathname()
  const { orgId: rawOrgId, teamId: rawTeamId } = useGlobalSearchParams<{ orgId: string; teamId: string }>()
  const orgId = head(castArray(rawOrgId)) ?? ''
  const teamId = head(castArray(rawTeamId)) ?? ''
  const { teams, isLoading } = useTeams()

  const navigateToInboxIfBare = useCallback(() => {
    applyTasksTabOrgEntry(
      {
        orgId,
        teams,
        teamsLoading: isLoading,
        isScreenFocused: true,
        pathname,
        teamId,
      },
      {
        replaceRoute: (href: string) => {
          router.replace(href as Href)
        },
      },
    )
  }, [orgId, isLoading, pathname, teamId, teams, router])

  return useMemo(
    () => ({
      tabPress: () => {
        navigateToInboxIfBare()
      },
      focus: () => {
        navigateToInboxIfBare()
      },
    }),
    [navigateToInboxIfBare],
  )
}
