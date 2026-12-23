import { type Ref, computed } from 'vue'
import { useAuth } from '@clerk/vue'
import { type User } from '@/types/User'
import { type Team } from '@/types/Team'
import { map } from 'lodash'
import { api } from '@convex/api'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'

export function useMe(): Readonly<Ref<Readonly<User | undefined>>> {
  const { isSignedIn } = useAuth()

  const { data } = useReactiveConvexQuery(
    api.users.getCurrentUserProfile,
    {},
    {
      enabled: computed(() => isSignedIn.value === true),
      transform: (result): User | undefined => {
        if (!result) return undefined

        const teams: Team[] = map(result.teams, (team) => ({
          _id: team._id,
          id: team._id,
          name: team.name,
          pictureUrl: team.pictureUrl,
          isDeletable: team.isDeletable,
          orgId: team.orgId,
          isActive: team.isActive ?? true,
        }))

        return {
          _id: result._id ?? '',
          clerkId: result.clerkId,
          email: result.email,
          firstName: result.firstName,
          lastName: result.lastName,
          pictureUrl: result.pictureUrl,
          appearance: result.appearance ?? 'light',
          shareUpdateChannel: result.shareUpdateChannel ?? 'push',
          teams,
        }
      },
    },
  )

  return data
}
