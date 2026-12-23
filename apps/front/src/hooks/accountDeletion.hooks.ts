import { useConvexMutation } from 'convex-vue'
import { api } from '@convex/api'

/** Starts account deletion (ADR-0015 in apps/convex): Convex deletes the data and the Clerk user. */
export function useDeleteCurrentUser() {
  const { mutate } = useConvexMutation(api.accountDeletion.deleteCurrentUser)

  return async () => {
    return await mutate({})
  }
}
