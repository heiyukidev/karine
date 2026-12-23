import { useEffect } from 'react'
import * as Notifications from 'expo-notifications'
import { useGlobalSearchParams, useRouter, type Href } from 'expo-router'
import { castArray, head } from 'lodash'
import { getTaskEditRoute } from '@/logic/routes'
import { applyNotificationIngressPlan, resolveNotificationIngressPlan } from '@/logic/notificationIngress'
import { markResumeIntent } from '@/logic/orgEntry'

/** Opens the Task a tapped notification points to. */
const openFromResponse = (
  response: Notifications.NotificationResponse,
  orgId: string,
  router: ReturnType<typeof useRouter>,
): boolean => {
  const plan = resolveNotificationIngressPlan(response)
  if (plan.kind !== 'body-tap') {
    return false
  }

  void applyNotificationIngressPlan(plan, {
    markResumeIntent,
    openTask: (taskId) => {
      router.push(getTaskEditRoute(orgId, taskId) as Href)
    },
  })
  return true
}

export const useNotificationNavigation = () => {
  const router = useRouter()
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId?: string }>()
  const orgId = head(castArray(rawOrgId))

  useEffect(() => {
    if (!orgId) return

    const handleResponse = (response: Notifications.NotificationResponse) => {
      const opened = openFromResponse(response, orgId, router)
      if (opened) {
        void Notifications.clearLastNotificationResponseAsync()
      }
    }

    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      handleResponse(response)
    })

    return () => {
      subscription.remove()
    }
  }, [orgId, router])
}
