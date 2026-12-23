import { useCallback } from 'react'
import { useGlobalSearchParams, useRouter, type Href } from 'expo-router'
import { getTaskEditRoute } from '@/logic/routes'

export function useOpenTaskEdit() {
  const router = useRouter()
  const { orgId } = useGlobalSearchParams<{ orgId?: string }>()

  return useCallback(
    (taskId: string) => {
      if (!orgId) return
      router.push(getTaskEditRoute(orgId, taskId) as Href)
    },
    [orgId, router],
  )
}
