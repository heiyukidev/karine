import { useMutation, useQuery, useQuery_experimental } from 'convex/react'
import { api } from '@convex/api'
import { useMemo } from 'react'
import { get } from 'lodash'
import { resolveShareStateQueryView, type ShareStateQueryStatus } from '@karine/task-logic/edit'
import { occurrenceWriteArgs } from '@karine/types/series'
import type { ConvexTask } from '@/hooks/tasks'

type ShareStateQueryResult = NonNullable<
  Extract<
    ReturnType<typeof useQuery_experimental<typeof api.taskSharing.getShareStateForTask>>,
    { status: 'success' }
  >['data']
>

export type ShareState = ShareStateQueryResult

export { resolveShareStateQueryView } from '@karine/task-logic/edit'

export const useShareStateForTask = (taskId: string | undefined) => {
  const writeArgs = useMemo(() => occurrenceWriteArgs(taskId ?? ''), [taskId])
  const skipped = !get(writeArgs, 'baseTaskId')
  const result = useQuery_experimental({
    query: api.taskSharing.getShareStateForTask,
    args: skipped ? 'skip' : { taskId: get(writeArgs, 'baseTaskId') },
    throwOnError: false,
  })

  const data = result.status === 'success' ? result.data : undefined
  const error = result.status === 'error' ? result.error : null

  return resolveShareStateQueryView({
    taskId,
    skipped,
    data,
    error,
  })
}

export const useSharedInboxTasks = (status = 'active') => {
  const data = useQuery(api.taskSharing.listSharedInboxForCurrentUser, { status })
  const tasks = useMemo(() => (data ?? []) as ConvexTask[], [data])
  return { tasks, isLoading: data === undefined }
}

export const useShareToContact = () => useMutation(api.taskSharing.shareToContact)

export const useUnshareFromContact = () => useMutation(api.taskSharing.unshareFromContact)

export const useUnshareFromUser = () => useMutation(api.taskSharing.unshareFromUser)

export const usePlaceMembership = () => useMutation(api.taskSharing.placeMembership)

export const useToggleMyDone = () => useMutation(api.taskSharing.toggleMyDone)

export const useSetTaskPublicLink = () => useMutation(api.taskPublicLink.setTaskPublicLink)

export type { ShareStateQueryStatus }
