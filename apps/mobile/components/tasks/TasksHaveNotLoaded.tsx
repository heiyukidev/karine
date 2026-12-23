import { useEffect } from 'react'
import { SafeAreaView, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { TaskFormSheetProvider, useTaskFormSheet } from '@/components/tasks/task-form-sheet'
import { TASKS_HAVE_NOT_LOADED } from '@/logic/offlineOrgOpen'

const NotLoadedInbox = () => {
  const { openCreate } = useTaskFormSheet()

  useEffect(() => {
    openCreate({ entryPoint: 'resume' })
  }, [openCreate])

  return (
    <SafeAreaView className="flex-1 bg-app">
      <View className="flex-1 items-center justify-center px-6">
        <Text className="text-secondary text-base text-center leading-relaxed">{TASKS_HAVE_NOT_LOADED}</Text>
      </View>
    </SafeAreaView>
  )
}

/** Inbox with Capture when this phone has a User and no last org. Submit waits until Inbox is on the phone. */
export const TasksHaveNotLoaded = () => (
  <TaskFormSheetProvider>
    <NotLoadedInbox />
  </TaskFormSheetProvider>
)
