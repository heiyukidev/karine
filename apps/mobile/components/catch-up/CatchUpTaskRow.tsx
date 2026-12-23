import { colors } from '@/lib/design-tokens'
import React, { useCallback, useMemo } from 'react'
import { View, Text, TouchableOpacity } from 'react-native'
import { includes, map } from 'lodash'
import { formatTaskDueSummary, getPriorityTextClass, type DateContext } from '@karine/task-logic/pipeline'
import { Priority, TaskStatus } from '@karine/types'
import { Calendar, FileText } from 'lucide-react-native'
import IconComponent from '@/components/atoms/Icon'
import TagComponent from '@/components/tags/TagComponent'
import { useOpenTaskEdit } from '@/hooks/useOpenTaskEdit'
import { useMarkTaskAsCompleted, useMarkTaskAsUncompleted } from '@/hooks/tasks'
import { useListDateContext } from '@/hooks/useListDateContext'
import { showToast } from '@/components/ui/toast'
import { ICON_SIZE_XS } from '@/lib/constants'
import type { CatchUpTask } from '@/hooks/catchUp'

const ELEVATED_PRIORITIES = [Priority.High, Priority.Medium]

interface Props {
  task: CatchUpTask
  dateContext?: DateContext
}

export default function CatchUpTaskRow({ task, dateContext }: Props) {
  const openTaskEdit = useOpenTaskEdit()
  const markAsCompleted = useMarkTaskAsCompleted()
  const markAsUncompleted = useMarkTaskAsUncompleted()
  const sessionDateContext = useListDateContext()
  const resolvedDateContext = dateContext ?? sessionDateContext

  const priorityTextClass = useMemo(() => getPriorityTextClass(task.priority), [task.priority])
  const priorityA11ySuffix = useMemo(
    () => (includes(ELEVATED_PRIORITIES, task.priority) ? `, ${task.priority} priority` : ''),
    [task.priority],
  )
  const dateTimeEvent = useMemo(
    () => formatTaskDueSummary({ dueTime: task.dueTime, endTime: task.endTime }, resolvedDateContext),
    [task.dueTime, task.endTime, resolvedDateContext],
  )

  const markAsDone = useCallback(async () => {
    try {
      await markAsCompleted({ taskId: task._id })
    } catch {
      showToast("Couldn't complete task")
    }
  }, [markAsCompleted, task._id])

  const markAsUnDone = useCallback(async () => {
    try {
      await markAsUncompleted({ taskId: task._id })
    } catch {
      showToast("Couldn't mark task active")
    }
  }, [markAsUncompleted, task._id])

  return (
    <TouchableOpacity
      onPress={() => openTaskEdit(task._id)}
      className="my-0.5 py-2 px-3 w-full border-b-2 border-b-line min-h-11 flex-row items-center gap-2"
    >
      <TouchableOpacity
        className="flex-none self-center min-w-11 min-h-11 items-center justify-center"
        onPress={task.status === TaskStatus.completed ? markAsUnDone : markAsDone}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: task.status === TaskStatus.completed }}
        accessibilityLabel={
          (task.status === TaskStatus.completed ? 'Mark incomplete' : 'Mark complete') + priorityA11ySuffix
        }
      >
        {task.status === TaskStatus.completed ? (
          <IconComponent name="SquareCheckBig" className={priorityTextClass} />
        ) : (
          <IconComponent name="Square" className={priorityTextClass} />
        )}
      </TouchableOpacity>
      <View className="flex-1 min-w-0">
        <View className="flex-row items-center gap-2">
          <View className="flex-1 min-w-0 flex-row items-center gap-1">
            {task.description ? <FileText size={ICON_SIZE_XS} color={colors.textSecondary} /> : null}
            <Text className="text-base flex-1" numberOfLines={1} style={{ color: colors.text }}>
              {task.title}
            </Text>
          </View>
          <View className="flex-shrink-0 flex-row">
            {map(task.tagIds ?? [], (tagId) => (
              <TagComponent key={tagId} tagId={tagId} />
            ))}
          </View>
        </View>
        {dateTimeEvent ? (
          <View className="flex-row flex-wrap items-center gap-x-2 gap-y-0 mt-1 min-w-0">
            <Calendar size={ICON_SIZE_XS} color={colors.textSecondary} />
            <Text className="text-sm min-w-0 shrink" style={{ flexShrink: 1, color: colors.textSecondary }}>
              {dateTimeEvent}
            </Text>
          </View>
        ) : null}
      </View>
    </TouchableOpacity>
  )
}
