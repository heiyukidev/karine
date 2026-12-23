import { computed } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { api } from '@convex/api'
import type { ShareUpdateChannel } from '@/types/Contact'
import { useMe } from '@/hooks/me.hooks'

export const useShareUpdateChannel = () => {
  const me = useMe()
  return computed(() => me.value?.shareUpdateChannel ?? 'push')
}

export const useUpdateShareUpdateChannel = () => {
  const { mutate } = useConvexMutation(api.users.updateShareUpdateChannelForCurrentUser)

  return async (channel: ShareUpdateChannel) => mutate({ channel })
}
