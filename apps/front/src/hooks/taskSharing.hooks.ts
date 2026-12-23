import { computed, type MaybeRef, toValue } from 'vue'
import { useAuth } from '@clerk/vue'
import { useConvexMutation } from 'convex-vue'
import { map } from 'lodash'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import { taskFromConvexRow } from '@/logic/fromConvexRow'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'

export const useSharedInboxTasks = (status?: MaybeRef<string | undefined>) => {
  const { isSignedIn } = useAuth()

  const queryArgs = computed(() => {
    const resolvedStatus = toValue(status)
    return resolvedStatus ? { status: resolvedStatus } : {}
  })

  const { data, isPending } = useReactiveConvexQuery(api.taskSharing.listSharedInboxForCurrentUser, queryArgs, {
    enabled: computed(() => !!isSignedIn.value),
    transform: (result) => map(result, taskFromConvexRow),
  })

  return {
    tasks: computed(() => data.value ?? []),
    isPending,
  }
}

export const useTaskShareState = (taskId: MaybeRef<string | undefined>) => {
  const { isSignedIn } = useAuth()

  const queryArgs = computed(() => ({ taskId: toValue(taskId) ?? '' }))

  const { data, isPending } = useReactiveConvexQuery(api.taskSharing.getShareStateForTask, queryArgs, {
    enabled: computed(() => !!isSignedIn.value && !!toValue(taskId)),
  })

  return {
    shareState: computed(() => data.value ?? null),
    isPending,
  }
}

export const useShareTaskToContact = () => {
  const { mutate } = useConvexMutation(api.taskSharing.shareToContact)
  return async (taskId: string, contactId: Id<'contacts'>) => mutate({ taskId, contactId })
}

export const useUnshareTaskFromContact = () => {
  const { mutate } = useConvexMutation(api.taskSharing.unshareFromContact)
  return async (taskId: string, contactId: Id<'contacts'>) => mutate({ taskId, contactId })
}

export const useUnshareTaskFromUser = () => {
  const { mutate } = useConvexMutation(api.taskSharing.unshareFromUser)
  return async (taskId: string, userId: string) => mutate({ taskId, userId })
}

export const usePlaceTaskMembership = () => {
  const { mutate } = useConvexMutation(api.taskSharing.placeMembership)
  return async (taskId: string, teamId: string) => mutate({ taskId, teamId })
}

export const useToggleMyDone = () => {
  const { mutate } = useConvexMutation(api.taskSharing.toggleMyDone)
  return async (taskId: string, myDone: boolean) => mutate({ taskId, myDone })
}
