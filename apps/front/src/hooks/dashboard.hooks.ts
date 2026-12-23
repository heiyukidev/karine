import { computed, toValue, type MaybeRef } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { get, map } from 'lodash'

import { api } from '@convex/api'
import type { Dashboard, DashboardInput, DashboardUpdateInput } from '@/types/Dashboard'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'

const mapDashboard = (d: unknown): Dashboard => ({
  _id: String(get(d, '_id') ?? ''),
  _creationTime: get(d, '_creationTime') as number | undefined,
  name: String(get(d, 'name') ?? ''),
  userId: String(get(d, 'userId') ?? ''),
  orgId: String(get(d, 'orgId') ?? ''),
  teamIds: (get(d, 'teamIds') as string[] | undefined) ?? [],
  isActive: (get(d, 'isActive') as boolean | undefined) ?? true,
})

export const useDashboards = (orgId: MaybeRef<string>) => {
  const { data, isPending, error } = useReactiveConvexQuery(
    api.dashboards.listForCurrentUser,
    computed(() => ({ orgId: toValue(orgId) })),
    {
      enabled: computed(() => !!toValue(orgId)),
      transform: (result) => map(result, mapDashboard),
    },
  )

  return { data, isLoading: isPending, error }
}

export const useDashboard = (id: MaybeRef<string>) => {
  const { data, isPending } = useReactiveConvexQuery(
    api.dashboards.getForCurrentUser,
    computed(() => ({ dashboardId: toValue(id) })),
    {
      enabled: computed(() => !!toValue(id)),
      transform: (result) => {
        if (!result) return null
        return mapDashboard(result)
      },
    },
  )

  return { data, isLoading: isPending }
}

export const useCreateDashboard = () => {
  const { mutate } = useConvexMutation(api.dashboards.createForCurrentUser)

  return async (input: DashboardInput) => {
    const result = await mutate({
      name: input.name,
      orgId: input.orgId,
      teamIds: input.teamIds,
    })
    return mapDashboard(result)
  }
}

export const useUpdateDashboard = () => {
  const { mutate } = useConvexMutation(api.dashboards.updateForCurrentUser)

  return async (id: string, input: DashboardUpdateInput) => {
    const result = await mutate({
      dashboardId: id,
      name: input.name,
      teamIds: input.teamIds,
    })
    return mapDashboard(result)
  }
}

export const useDeleteDashboard = () => {
  const { mutate } = useConvexMutation(api.dashboards.deleteForCurrentUser)

  return async (id: string, _orgId: string) => {
    void _orgId
    await mutate({ dashboardId: id })
  }
}
