import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { trim } from 'lodash'
import {
  applyNotificationIngressPlan,
  peekColdStartNotificationResponse,
  resolveNotificationIngressPlan,
  type NotificationActionPost,
  type NotificationResponseLike,
} from '@/logic/notificationIngress'

export const BACKGROUND_NOTIFICATION_TASK = 'BACKGROUND-NOTIFICATION-TASK'

const convexSiteUrl = (): string | null => {
  const raw = process.env.EXPO_PUBLIC_CONVEX_SITE_URL
  if (raw === undefined || trim(raw) === '') return null
  return trim(raw).replace(/\/$/, '')
}

const postNotificationAction: NotificationActionPost = async ({ actionToken, action }) => {
  const siteUrl = convexSiteUrl()
  if (!siteUrl) return

  await fetch(`${siteUrl}/notifications/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ actionToken, action }),
  })
}

export const handleNotificationActionResponse = async (response: NotificationResponseLike | null | undefined) => {
  if (!response) return

  const plan = resolveNotificationIngressPlan(response)
  if (plan.kind !== 'quick-action') return

  await applyNotificationIngressPlan(plan, { post: postNotificationAction })
}

TaskManager.defineTask(BACKGROUND_NOTIFICATION_TASK, async ({ data, error }) => {
  if (error) return
  await handleNotificationActionResponse(data as Notifications.NotificationResponse | undefined)
})

void Notifications.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK).catch(() => {
  // Registration may fail on unsupported platforms
})

if (Platform.OS === 'ios') {
  Notifications.addNotificationResponseReceivedListener((response) => {
    void handleNotificationActionResponse(response)
  })

  void peekColdStartNotificationResponse().then((response) => {
    void handleNotificationActionResponse(response)
  })
}
