import type { ReactNode } from 'react'
import { SafeAreaView, ScrollView } from 'react-native'

export default function TaskListSurfaceLayout({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView className="flex-1 bg-app">
      <ScrollView className="px-8 bg-app h-full">{children}</ScrollView>
    </SafeAreaView>
  )
}
