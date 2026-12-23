import { useIsFocused } from '@react-navigation/native'
import { useNavigation } from 'expo-router'
import { useLayoutEffect } from 'react'
import { applyTasksDrawerTitle } from '@/logic/tasksDrawerTitle'

export const useTasksDrawerTitle = (title: string) => {
  const navigation = useNavigation()
  const isFocused = useIsFocused()

  useLayoutEffect(() => {
    if (!isFocused) return
    applyTasksDrawerTitle(title, navigation)
  }, [isFocused, navigation, title])
}
