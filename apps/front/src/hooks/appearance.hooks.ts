import { useConvexMutation } from 'convex-vue'
import { api } from '@convex/api'
import type { Appearance } from '@/lib/appearance'

export function useUpdateAppearance() {
  const { mutate } = useConvexMutation(api.users.updateAppearanceForCurrentUser)

  return async (appearance: Appearance) => {
    return await mutate({ appearance })
  }
}
