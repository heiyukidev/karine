import { View } from 'react-native'
import { isEmpty as _isEmpty, map } from 'lodash'
import type { Task } from '@karine/types'
import TaskListElement from './TaskListElement'
import { Text } from '../ui/text'
import { taskFabTokens } from '@/lib/design-tokens'
import { useListDateContext } from '@/hooks/useListDateContext'

type Props = {
  tasks: readonly Task[]
  childrenMap: Map<string, Task[]>
  emptyMessage?: string
}

export default function FlatTaskView({ tasks, emptyMessage = 'No tasks found' }: Props) {
  const dateContext = useListDateContext()

  if (_isEmpty(tasks)) {
    return <Text className="text-secondary text-base mt-8">{emptyMessage}</Text>
  }

  return (
    <View className="mt-4" style={{ paddingBottom: taskFabTokens.listClearance }}>
      {map(tasks, (task) => (
        <TaskListElement key={task.id} task={task} dateContext={dateContext} />
      ))}
    </View>
  )
}
