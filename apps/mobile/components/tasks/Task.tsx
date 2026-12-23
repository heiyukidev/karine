import { colors, priorityColors } from '@/lib/design-tokens'
import React, { useCallback, useMemo } from 'react'
import { View, Text, TouchableOpacity } from 'react-native'
import type { TaskView } from '@/types/Task'
import TagComponent from '../tags/TagComponent'
import { FUTURE_SLOT_NOTICE, isGoogleLockedTask } from '@karine/task-logic/edit'
import { formatTaskDueSummary, isOverdue as checkIsOverdue, type DateContext } from '@karine/task-logic/pipeline'
import { getRecurrenceDisplayText } from '@karine/recurrence/display'
import { Priority, TaskStatus } from '@karine/types'
import { isFutureSlot, seriesState } from '@karine/types/series'
import { get, includes, map } from 'lodash'
import { useMarkTaskAsCompleted, useMarkTaskAsUncompleted } from '@/hooks/tasks'
import { useOpenTaskEdit } from '@/hooks/useOpenTaskEdit'
import { useTaskDidNotSaveMark } from '@/hooks/useTaskDidNotSaveMark'
import { showToast } from '@/components/ui/toast'
import { AlertCircle, Check, CloudOff, FileText, Repeat } from 'lucide-react-native'
import { ICON_SIZE_XS } from '@/lib/constants'

const ELEVATED_PRIORITIES = [Priority.High, Priority.Medium]

interface TaskProps {
  task: TaskView
  dateContext: DateContext
}

const TaskComponent = ({ task, dateContext }: TaskProps) => {
  const openTaskEdit = useOpenTaskEdit()
  const didNotSave = useTaskDidNotSaveMark(task.id)

  const markAsCompleted = useMarkTaskAsCompleted()
  const markAsUncompleted = useMarkTaskAsUncompleted()

  const markAsDone = useCallback(async () => {
    if (isFutureSlot(task, Date.now())) {
      showToast(FUTURE_SLOT_NOTICE)
      return
    }
    try {
      await markAsCompleted({ taskId: task.id })
    } catch {
      showToast("Couldn't complete task")
    }
  }, [markAsCompleted, task])

  const markAsUnDone = useCallback(async () => {
    try {
      await markAsUncompleted({ taskId: task.id })
    } catch {
      showToast("Couldn't mark task active")
    }
  }, [markAsUncompleted, task.id])

  const editTask = useCallback(
    (id: string) => {
      openTaskEdit(id)
    },
    [openTaskEdit],
  )

  const priorityA11ySuffix = useMemo(
    () => (includes(ELEVATED_PRIORITIES, task.priority) ? `, ${task.priority} priority` : ''),
    [task.priority],
  )

  const dateTimeEvent = useMemo(() => formatTaskDueSummary(task, dateContext), [task, dateContext])

  const hasActiveRecurrence = useMemo(() => get(seriesState(task), 'recurrenceOn'), [task])
  const isGoogleEvent = useMemo(() => isGoogleLockedTask(task), [task])

  const recurrenceText = useMemo(() => getRecurrenceDisplayText(task.recurrence), [task])

  const isOverdue = useMemo(() => checkIsOverdue(task, dateContext), [task, dateContext])

  const isCompleted = task.status === TaskStatus.completed
  const isNotOpenYet = isFutureSlot(task, dateContext.nowMs)
  const priorityColor = get(priorityColors, task.priority ?? '', colors.priorityNone)

  return (
    <TouchableOpacity
      className="w-full min-h-11 flex-row items-center pl-1 pr-3 py-1 rounded-md overflow-hidden active:bg-active"
      onPress={() => editTask(task.id)}
      testID={`task-row-${task.id}`}
      accessibilityLabel={`Task, ${task.title}`}
    >
      <TouchableOpacity
        className="flex-none self-center min-w-11 min-h-11 items-center justify-center"
        onPress={isCompleted ? markAsUnDone : markAsDone}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isCompleted }}
        accessibilityLabel={(isCompleted ? 'Mark incomplete' : 'Mark complete') + priorityA11ySuffix}
        accessibilityHint={isNotOpenYet ? FUTURE_SLOT_NOTICE : undefined}
      >
        <View
          className="w-4 h-4 rounded-sm items-center justify-center"
          style={{
            opacity: isNotOpenYet ? 0.4 : 1,
            borderWidth: 1.5,
            borderColor: isCompleted ? colors.textTertiary : priorityColor,
            backgroundColor: isCompleted ? colors.textTertiary : 'transparent',
          }}
        >
          {isCompleted ? <Check size={10} strokeWidth={3} color={colors.onAccent} /> : null}
        </View>
      </TouchableOpacity>

      <View style={{ flex: 1, minWidth: 0 }}>
        <View className="flex-row items-center gap-2">
          <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {didNotSave ? (
              <View accessibilityLabel="Didn't save" testID={`task-did-not-save-${task.id}`}>
                <CloudOff size={ICON_SIZE_XS} color={colors.warning} />
              </View>
            ) : null}
            <Text
              className={isCompleted ? 'text-base text-tertiary line-through' : 'text-base text-primary'}
              numberOfLines={1}
              style={{ flex: 1 }}
            >
              {task.title}
            </Text>
          </View>

          <View style={{ flexShrink: 0 }} className="flex flex-row gap-1">
            {map(task.tagIds ?? [], (tagId) => (
              <TagComponent key={tagId} tagId={tagId} />
            ))}
          </View>
        </View>

        <View className="flex-row flex-wrap items-center gap-x-1.5 gap-y-0 min-w-0">
          {task.description ? <FileText size={ICON_SIZE_XS} strokeWidth={1.75} color={colors.textTertiary} /> : null}
          {hasActiveRecurrence && dateTimeEvent ? (
            <Repeat size={ICON_SIZE_XS} strokeWidth={1.75} color={colors.textTertiary} />
          ) : null}
          {isOverdue ? <AlertCircle size={ICON_SIZE_XS} strokeWidth={1.75} color={colors.danger} /> : null}
          {dateTimeEvent ? (
            <Text
              className={`text-xs min-w-0 shrink ${isOverdue ? 'text-danger' : 'text-accent-text'}`}
              style={{ flexShrink: 1 }}
            >
              {dateTimeEvent}
            </Text>
          ) : null}
          {hasActiveRecurrence && recurrenceText ? (
            <Text className="text-xs text-tertiary">{recurrenceText}</Text>
          ) : null}
          {isGoogleEvent && !hasActiveRecurrence && task.calendarName ? (
            <Text className="text-xs text-tertiary">{task.calendarName}</Text>
          ) : null}
        </View>
      </View>
    </TouchableOpacity>
  )
}

export default TaskComponent
