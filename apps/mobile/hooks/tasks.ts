import { committed, useDeviceCopyWatch, useOrgDeviceCopy } from '@/hooks/deviceCopy'
import { useQuery, useQuery_experimental, useMutation } from 'convex/react'
import { api } from '@convex/api'
import { assign, get, pick } from 'lodash'
import { useMemo } from 'react'
import { occurrenceWriteArgs } from '@karine/types/series'
import { loadOpenedTask } from '@karine/task-logic/edit'
import { isOpenedTaskLoading } from '@/logic/openedTask'

export type ConvexTask = NonNullable<ReturnType<typeof useQuery<typeof api.tasks.listForCurrentUser>>>[number]

export const useTask = (taskId: string | undefined) => {
  const copy = useOrgDeviceCopy()

  const writeArgs = useMemo(() => occurrenceWriteArgs(taskId ?? ''), [taskId])
  const baseTaskId = get(writeArgs, 'baseTaskId')

  const live = useQuery(api.tasks.getForCurrentUser, baseTaskId ? { taskId: baseTaskId } : 'skip')

  const raw = useDeviceCopyWatch(copy, { type: 'task', taskId: taskId ?? '', live })

  const projected = useMemo(() => {
    if (!baseTaskId || !raw) return null
    const loaded = loadOpenedTask(raw, taskId)
    const leftover = pick(raw, ['isPublic', 'publicToken'])
    return {
      formRow: assign({}, get(loaded, 'formRow'), leftover),
      seriesHead: assign({}, get(loaded, 'seriesHead'), leftover),
    }
  }, [baseTaskId, raw, taskId])

  const formRow = get(projected, 'formRow') ?? null
  const seriesHead = get(projected, 'seriesHead') ?? null

  return {
    task: formRow,
    formRow,
    seriesHead,
    isLoadingTaskById: isOpenedTaskLoading({ baseTaskId, live, raw }),
  }
}

export function useMarkTaskAsCompleted() {
  const copy = useOrgDeviceCopy()
  return (args: { taskId: string; occurrenceDueTime?: number }) =>
    committed(copy.write({ type: 'completeTask', taskId: args.taskId, occurrenceDueTime: args.occurrenceDueTime }))
}

export function useMarkTaskAsUncompleted() {
  const copy = useOrgDeviceCopy()
  return (args: { taskId: string; occurrenceDueTime?: number }) =>
    committed(copy.write({ type: 'uncompleteTask', taskId: args.taskId, occurrenceDueTime: args.occurrenceDueTime }))
}

export function useGetImageUrl(storageId: string | undefined, taskId?: string) {
  return useQuery(
    api.tasks.getImageUrl,
    storageId ? (taskId ? { storageId: storageId as any, taskId } : { storageId: storageId as any }) : 'skip',
  )
}

export function useArchiveTask() {
  const copy = useOrgDeviceCopy()
  return (args: { taskId: string; archiveAllNext?: boolean; occurrenceDueTime?: number }) =>
    committed(
      copy.write({
        type: 'archiveTask',
        taskId: args.taskId,
        occurrenceDueTime: args.occurrenceDueTime,
        archiveAllNext: args.archiveAllNext,
      }),
    )
}

export function useUnarchiveTask() {
  const copy = useOrgDeviceCopy()
  return (args: { taskId: string }) => committed(copy.write({ type: 'unarchiveTask', taskId: args.taskId }))
}

export function usePauseSeries() {
  const copy = useOrgDeviceCopy()
  return (args: { taskId: string }) => committed(copy.write({ type: 'pauseHabit', taskId: args.taskId }))
}

export function useReenableSeries() {
  const copy = useOrgDeviceCopy()
  return (args: { taskId: string }) => committed(copy.write({ type: 'reenableHabit', taskId: args.taskId }))
}

/**
 * Unarchive scope for the opened Task. A Convex query error must not throw into
 * render here: the edit page opens Device-copy Tasks (pending Create ids, rows the
 * server no longer has, shared rows the user cannot write) and a thrown render
 * error has no boundary above this screen, so in a release build it crashes the
 * app. Missing / refused scope reads as no scope, same as the share-state query.
 */
export function useUnarchiveScope(taskId: string | undefined) {
  const writeArgs = useMemo(() => occurrenceWriteArgs(taskId ?? ''), [taskId])
  const baseTaskId = get(writeArgs, 'baseTaskId')
  const result = useQuery_experimental({
    query: api.tasks.getUnarchiveScopeForCurrentUser,
    args: baseTaskId ? { taskId: baseTaskId } : 'skip',
    throwOnError: false,
  })
  return result.status === 'success' ? (result.data ?? undefined) : undefined
}

export function useDeleteTask() {
  const copy = useOrgDeviceCopy()
  return (args: { taskId: string; deleteAllNext?: boolean; occurrenceDueTime?: number }) =>
    committed(
      copy.write({
        type: 'deleteTask',
        taskId: args.taskId,
        occurrenceDueTime: args.occurrenceDueTime,
        deleteAllNext: args.deleteAllNext,
      }),
    )
}

export function useRecordTaskImageExport() {
  return useMutation(api.tasks.recordTaskImageExport)
}
