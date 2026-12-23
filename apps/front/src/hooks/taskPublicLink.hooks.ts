import { computed, type MaybeRef, toValue } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { api } from '@convex/api'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'

export type PublicTaskTagChip = {
  title: string
  color: string
}

export type PublicTaskView = {
  title: string
  description?: string
  tags: PublicTaskTagChip[]
  dueTime?: number
  endTime?: number
}

export const usePublicTaskByToken = (token: MaybeRef<string | undefined>) => {
  const queryArgs = computed(() => ({ token: toValue(token) ?? '' }))

  const { data, isPending } = useReactiveConvexQuery(api.taskPublicLink.getTaskByPublicToken, queryArgs, {
    enabled: computed(() => !!toValue(token)),
    public: true,
  })

  return {
    task: computed(() => (data.value as PublicTaskView | null) ?? null),
    isPending,
  }
}

export const useSetTaskPublicLink = () => {
  const { mutate } = useConvexMutation(api.taskPublicLink.setTaskPublicLink)
  return async (taskId: string, isPublic: boolean) =>
    mutate({ taskId, isPublic }) as Promise<{ isPublic: boolean; publicUrl: string | null }>
}
