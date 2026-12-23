import { colors, taskFabTokens } from '@/lib/design-tokens'
import { useCallback, useEffect, useState } from 'react'
import { TouchableOpacity, View } from 'react-native'
import type { Task } from '@karine/types'
import type { DateContext } from '@karine/task-logic/pipeline'
import { ChevronRight } from 'lucide-react-native'
import { ICON_SIZE_SM } from '@/lib/constants'
import TaskListElement from './TaskListElement'
import { Text } from '../ui/text'
import { map } from 'lodash'

interface TaskListProps {
  label: string
  taskCount: number
  tasks: readonly Task[]
  childrenMap: Map<string, Task[]>
  dateContext: DateContext
  openDefault?: boolean
  forceExpanded?: boolean
  isLast?: boolean
}

export default function TasksList({
  label,
  taskCount,
  tasks,
  childrenMap: _childrenMap,
  dateContext,
  openDefault = false,
  forceExpanded = false,
  isLast,
}: TaskListProps) {
  const [isOpen, setIsOpen] = useState(!!openDefault || !!forceExpanded)

  useEffect(() => {
    if (forceExpanded) setIsOpen(true)
  }, [forceExpanded])

  const toggle = useCallback(() => {
    setIsOpen((o) => !o)
  }, [])

  return (
    <View className="w-full mb-2" style={isLast ? { paddingBottom: taskFabTokens.listClearance } : undefined}>
      <TouchableOpacity
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${taskCount}`}
        accessibilityState={{ expanded: isOpen }}
        className="min-h-11 flex-row items-center gap-1.5 px-2 py-2 rounded-md active:bg-active"
      >
        <View style={{ transform: [{ rotate: isOpen ? '90deg' : '0deg' }] }}>
          <ChevronRight color={colors.textTertiary} size={ICON_SIZE_SM} strokeWidth={1.75} />
        </View>
        <View className="flex-1 flex-row flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <Text className="font-semibold text-sm text-primary shrink-0">{label}</Text>
          <Text className="text-xs text-tertiary tabular-nums">{taskCount}</Text>
        </View>
      </TouchableOpacity>
      {isOpen && tasks?.length > 0 ? (
        <View>
          {map(tasks, (task) => (
            <TaskListElement key={task.id} task={task} dateContext={dateContext} />
          ))}
        </View>
      ) : null}
    </View>
  )
}
