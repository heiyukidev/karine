import { useConvexMutation } from 'convex-vue'
import { api } from '@convex/api'

export function useUpdateProfile() {
  const { mutate } = useConvexMutation(api.users.updateProfileForCurrentUser)

  return async (firstName: string, lastName: string) => {
    const result = await mutate({
      firstName,
      lastName,
    })
    return result
  }
}
