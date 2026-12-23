import { computed, type MaybeRef, toValue } from 'vue'
import { useAuth } from '@clerk/vue'
import { useConvexMutation } from 'convex-vue'
import { map } from 'lodash'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'

export const useListShareState = (teamId: MaybeRef<string | undefined>) => {
  const { isSignedIn } = useAuth()

  const queryArgs = computed(() => ({ teamId: toValue(teamId) ?? '' }))

  const { data, isPending } = useReactiveConvexQuery(api.listSharing.getShareStateForList, queryArgs, {
    enabled: computed(() => !!isSignedIn.value && !!toValue(teamId)),
  })

  return {
    shareState: computed(() => data.value ?? null),
    isPending,
  }
}

export const useListShareHistory = (teamId: MaybeRef<string | undefined>) => {
  const { isSignedIn } = useAuth()

  const queryArgs = computed(() => ({ teamId: toValue(teamId) ?? '' }))

  const { data, isPending } = useReactiveConvexQuery(api.listSharing.listShareHistoryForList, queryArgs, {
    enabled: computed(() => !!isSignedIn.value && !!toValue(teamId)),
  })

  return {
    history: computed(() => data.value ?? []),
    isPending,
  }
}

export const useShareListToContact = () => {
  const { mutate } = useConvexMutation(api.listSharing.shareListToContact)
  return async (teamId: string, contactId: Id<'contacts'>) => mutate({ teamId, contactId })
}

export const useUnshareListFromContact = () => {
  const { mutate } = useConvexMutation(api.listSharing.unshareListFromContact)
  return async (teamId: string, contactId: Id<'contacts'>) => mutate({ teamId, contactId })
}

export const useUnshareListFromUser = () => {
  const { mutate } = useConvexMutation(api.listSharing.unshareListFromUser)
  return async (teamId: string, userId: string) => mutate({ teamId, userId })
}

export const useOwnedTeams = (orgId: MaybeRef<string | undefined>) => {
  const { isSignedIn } = useAuth()

  const queryArgs = computed(() => {
    const org = toValue(orgId)
    return org ? { orgId: org, isOwner: true } : {}
  })

  const { data, isPending } = useReactiveConvexQuery(api.teams.listForCurrentUser, queryArgs, {
    enabled: computed(() => !!isSignedIn.value && !!toValue(orgId)),
    transform: (result) =>
      map(result as { _id: string; name: string }[], (team) => ({
        _id: team._id,
        name: team.name,
      })),
  })

  return {
    ownedTeams: computed(() => data.value ?? []),
    isPending,
  }
}
