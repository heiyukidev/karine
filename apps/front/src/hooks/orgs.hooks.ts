import { computed } from 'vue'
import { useAuth } from '@clerk/vue'
import { useConvexMutation } from 'convex-vue'
import { map } from 'lodash'
import { api } from '@convex/api'
import type { Org } from '@/types/Org'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'

export const useOrgs = () => {
  const { isSignedIn } = useAuth()

  const { data } = useReactiveConvexQuery(
    api.orgs.listForCurrentUser,
    { isActive: true },
    {
      enabled: computed(() => !!isSignedIn.value),
      transform: (result) =>
        map(
          result,
          (org): Org => ({
            _id: org._id,
            id: org._id,
            name: org.name,
            pictureUrl: org.pictureUrl,
          }),
        ),
    },
  )

  const orgs = computed(() => data.value ?? [])

  return { orgs }
}

export const useCreateOrg = () => {
  const { mutate } = useConvexMutation(api.orgs.createForCurrentUser)

  return async (input: { name: string }) => {
    const result = await mutate({ name: input.name })
    return result
  }
}
