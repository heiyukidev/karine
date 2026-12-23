import { View } from 'react-native'
import TaskComponent from './Task'
import type { TaskView } from '@/types/Task'
import type { DateContext } from '@karine/task-logic/pipeline'

type Props = {
  task: TaskView
  dateContext: DateContext
}

export default function TaskListElement({ task, dateContext }: Props) {
  return (
    <View>
      <TaskComponent task={task} dateContext={dateContext} />
    </View>
  )
}
