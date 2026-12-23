import { useEffect } from 'react'
import { useGlobalSearchParams, router, type Href } from 'expo-router'
import { View } from 'react-native'
import { head, castArray } from 'lodash'
import { getTaskEditRoute } from '@/logic/routes'
import { markResumeIntent } from '@/logic/orgEntry'

export default function TaskDeepLinkAdapter() {
  const { orgId: rawOrgId, taskId: rawTaskId } = useGlobalSearchParams<{ orgId?: string; taskId?: string }>()
  const orgId = head(castArray(rawOrgId))
  const taskId = head(castArray(rawTaskId))

  useEffect(() => {
    if (!taskId || !orgId) return
    markResumeIntent()
    router.replace(getTaskEditRoute(orgId, taskId) as Href)
  }, [orgId, taskId])

  return <View className="flex-1 bg-app" />
}
