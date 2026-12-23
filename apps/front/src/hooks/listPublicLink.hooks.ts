import { computed, type MaybeRef, toValue } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { api } from '@convex/api'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'
import type { PublicTaskView } from '@/hooks/taskPublicLink.hooks'

export type PublicListView = {
  name: string
  tasks: PublicTaskView[]
}

export const usePublicListByToken = (token: MaybeRef<string | undefined>) => {
  const queryArgs = computed(() => ({ token: toValue(token) ?? '' }))

  const { data, isPending } = useReactiveConvexQuery(api.listPublicLink.getListByPublicToken, queryArgs, {
    enabled: computed(() => !!toValue(token)),
    public: true,
  })

  return {
    list: computed(() => (data.value as PublicListView | null) ?? null),
    isPending,
  }
}

export const useSetListPublicLink = () => {
  const { mutate } = useConvexMutation(api.listPublicLink.setListPublicLink)
  return async (teamId: string, isPublic: boolean) =>
    mutate({ teamId, isPublic }) as Promise<{ isPublic: boolean; publicUrl: string | null }>
}
