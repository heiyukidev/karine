import { useEffect, useRef } from 'react'
import { AppState, Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import * as Device from 'expo-device'
import Constants from 'expo-constants'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useMutation } from 'convex/react'
import { useAuth } from '@clerk/clerk-expo'
import { api } from '@convex/api'
import {
  NOTIFICATION_ACTION_ARCHIVE,
  NOTIFICATION_ACTION_DONE,
  TASK_ACTIONS_CATEGORY,
  TASK_DONE_ACTIONS_CATEGORY,
} from '@karine/types/notification-action'

const PUSH_TOKEN_STORAGE_KEY = 'karine_last_registered_push_token'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

const registerTaskNotificationCategories = async () => {
  if (Platform.OS !== 'ios') return
  await Notifications.setNotificationCategoryAsync(TASK_ACTIONS_CATEGORY, [
    {
      identifier: NOTIFICATION_ACTION_DONE,
      buttonTitle: 'Mark Done',
      options: { opensAppToForeground: false },
    },
    {
      identifier: NOTIFICATION_ACTION_ARCHIVE,
      buttonTitle: 'Archive',
      options: { opensAppToForeground: false, isDestructive: true },
    },
  ])
  await Notifications.setNotificationCategoryAsync(TASK_DONE_ACTIONS_CATEGORY, [
    {
      identifier: NOTIFICATION_ACTION_DONE,
      buttonTitle: 'Mark Done',
      options: { opensAppToForeground: false },
    },
  ])
}

void registerTaskNotificationCategories().catch(() => {
  // Category registration may fail on unsupported platforms
})

export const useExpoPushToken = () => {
  const { isSignedIn } = useAuth()
  const recordToken = useMutation(api.users.recordPushNotificationToken)
  const appStateRef = useRef(AppState.currentState)

  useEffect(() => {
    Notifications.setBadgeCountAsync(0)

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (appStateRef.current.match(/inactive|background/) && nextAppState === 'active') {
        Notifications.setBadgeCountAsync(0)
      }
      appStateRef.current = nextAppState
    })

    return () => subscription.remove()
  }, [])

  useEffect(() => {
    if (!isSignedIn) return

    registerForPushNotificationsAsync()
      .then(async (token) => {
        if (!token) return
        const lastRegistered = await AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY)
        if (lastRegistered === token) return

        await recordToken({ token })
        await AsyncStorage.setItem(PUSH_TOKEN_STORAGE_KEY, token)
      })
      .catch((err) => console.error('Failed to register push notifications:', err))
  }, [isSignedIn, recordToken])
}

async function registerForPushNotificationsAsync() {
  let token
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('task_reminders', {
      name: 'Task reminders',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      enableVibrate: true,
      sound: 'default',
      lightColor: '#FF231F7C',
    })
  }
  if (Device.isDevice) {
    const { status: existingStatus } = await Notifications.getPermissionsAsync()
    let finalStatus = existingStatus
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowBadge: true, allowSound: true },
      })
      finalStatus = status
    }
    if (finalStatus !== 'granted') return null
    try {
      const projectId = Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId
      if (!projectId) throw new Error('Project ID not found')
      token = (await Notifications.getExpoPushTokenAsync({ projectId })).data
    } catch (e) {
      console.error('Error getting push token:', e)
      return null
    }
  }
  return token ?? null
}
