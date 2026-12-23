import { get } from 'lodash'

/** How a Reminder push rings: sound, high priority, and the Android channel the app registers. */
export const taskDueNotificationDelivery = () => ({
  sound: 'default' as const,
  priority: 'high' as const,
  interruptionLevel: 'active' as const,
  channelId: 'task_reminders',
})

/** The push component's refusal for a User with no device registered. */
export const isNoPushTokenError = (reason: unknown) => {
  if (get(reason, 'data.code') === 'NoPushToken') return true
  const message = get(reason, 'message', '')
  return typeof message === 'string' && message.includes('NoPushToken')
}
