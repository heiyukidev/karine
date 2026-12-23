import { useQuery, useMutation } from 'convex/react'
import { api } from '@convex/api'
import { useMemo } from 'react'
import { sortBy } from 'lodash'

export type ConvexDashboard = NonNullable<ReturnType<typeof useQuery<typeof api.dashboards.listForCurrentUser>>>[number]

export const useDashboards = (orgId: string) => {
  const data = useQuery(api.dashboards.listForCurrentUser, orgId ? { orgId } : 'skip')
  const dashboards = useMemo(() => sortBy(data ?? [], '_creationTime'), [data])
  return { dashboards }
}

export const useCreateDashboard = () => useMutation(api.dashboards.createForCurrentUser)

export const useUpdateDashboard = () => useMutation(api.dashboards.updateForCurrentUser)

export const useDeleteDashboard = () => useMutation(api.dashboards.deleteForCurrentUser)
