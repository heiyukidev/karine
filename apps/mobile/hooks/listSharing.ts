import { useQuery, useMutation } from 'convex/react'
import { api } from '@convex/api'
import { useMemo } from 'react'

export type ListShareState = NonNullable<ReturnType<typeof useQuery<typeof api.listSharing.getShareStateForList>>>

export const useShareStateForList = (teamId: string | undefined) => {
  const data = useQuery(api.listSharing.getShareStateForList, teamId ? { teamId } : 'skip')
  return { shareState: data ?? null, isLoading: teamId !== undefined && data === undefined }
}

export const useListShareHistory = (teamId: string | undefined) => {
  const data = useQuery(api.listSharing.listShareHistoryForList, teamId ? { teamId } : 'skip')
  return { history: data ?? [], isLoading: teamId !== undefined && data === undefined }
}

export const useShareListToContact = () => useMutation(api.listSharing.shareListToContact)

export const useUnshareListFromContact = () => useMutation(api.listSharing.unshareListFromContact)

export const useUnshareListFromUser = () => useMutation(api.listSharing.unshareListFromUser)

export const useSetListPublicLink = () => useMutation(api.listPublicLink.setListPublicLink)

export const useOwnedTeams = (orgId: string | undefined) => {
  const data = useQuery(api.teams.listForCurrentUser, orgId ? { orgId, isOwner: true } : 'skip')
  const teams = useMemo(() => data ?? [], [data])
  return { teams, isLoading: orgId !== undefined && data === undefined }
}
