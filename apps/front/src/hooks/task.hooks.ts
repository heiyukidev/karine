import type { TaskInput } from '@karine/types'
import type { TaskView } from '@/types/Task'
import { computed, toValue, type ComputedRef, type MaybeRef, type MaybeRefOrGetter } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { compact, get, map, uniq, flatMap, omit, trim } from 'lodash'
import { useTasksFilters } from '@/hooks/useTasksFilters'
import { notify } from '@/lib/toast'
import { occurrenceMutationArgs, occurrenceWriteArgs } from '@karine/types/series'
import { taskFromConvexRow, wrapOpenedTaskLoad } from '@/logic/fromConvexRow'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import type { FunctionArgs } from 'convex/server'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'
import { useQueryAsOfMs } from '@/hooks/useQueryAsOfMs'

const normalizeTeamIds = (teamIds?: string[] | readonly string[] | string): string[] => {
  if (!teamIds) return []
  const values: readonly string[] = typeof teamIds === 'string' ? [teamIds] : teamIds
  const flattened = flatMap(values, (value) => value.split(','))
  return uniq(compact(map(flattened, (v) => v.trim())))
}

const handleConvexError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)

  if (message.includes('Access denied')) {
    notify({
      title: 'Access denied',
      text: 'You do not have access to this organization or one of the selected teams.',
      type: 'error',
    })
  } else if (message.includes('not found')) {
    notify({
      title: 'Not found',
      text: 'The selected resource is missing or invalid. Please refresh and try again.',
      type: 'error',
    })
  }
}

const getRequiredOrgId = (orgId: MaybeRef<string | undefined>) => {
  const value = toValue(orgId)
  if (!value) {
    throw new Error('Missing org context for task API call')
  }
  return value
}

/** Storage ids reach the web as plain strings; Convex's `v.id('_storage')` validator checks them on arrival. */
const storageIdArg = (storageId: string) => storageId as Id<'_storage'>

const flattenTasksForList = (tasks: TaskView[]): TaskView[] =>
  map(tasks, (t) => ({ ...t, childTasks: [] as TaskView[] }))

export function useCreateTask(orgId: MaybeRef<string | undefined>) {
  const { mutate } = useConvexMutation(api.tasks.createForCurrentUser)
  const createTask = async (task: TaskInput & { timezone?: string }): Promise<TaskView> => {
    try {
      getRequiredOrgId(orgId)
      const result = await mutate({
        title: task.title,
        description: task.description,
        teamId: task.teamId,
        tagIds: task.tagIds,
        priority: task.priority,
        ...(task.dueTime !== undefined ? { dueTime: task.dueTime } : {}),
        ...(task.recurrence ? { recurrence: task.recurrence } : {}),
        ...(task.imageStorageId ? { imageStorageId: storageIdArg(task.imageStorageId) } : {}),
        ...(get(task, 'timezone') ? { timezone: get(task, 'timezone') } : {}),
      })
      return taskFromConvexRow(result)
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
  return createTask
}

export function useChildTasks(parentId: MaybeRef<string | undefined>) {
  const queryArgs = computed(() => ({ baseTaskId: toValue(parentId) ?? '' }))
  const { data, isPending } = useReactiveConvexQuery(api.tasks.listChildrenForCurrentUser, queryArgs, {
    enabled: computed(() => Boolean(toValue(parentId))),
    transform: (result) => map(result, taskFromConvexRow),
  })
  return { children: data, isPending }
}

export function useCreateWebSubtask(orgId: MaybeRef<string | undefined>) {
  const { mutate } = useConvexMutation(api.tasks.createWebSubtask)
  return async (args: { parentId: string; title: string; createId: string }) => {
    try {
      getRequiredOrgId(orgId)
      const result = await mutate({
        parentId: args.parentId,
        title: trim(args.title),
        createId: args.createId,
      })
      return taskFromConvexRow(result)
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
}

export function useUpdateTask(orgId: MaybeRef<string | undefined>) {
  type UpdateTaskPayload = Omit<Partial<TaskView>, 'dueTime' | 'recurrence' | 'imageStorageId'> & {
    dueTime?: number | null
    recurrence?: TaskView['recurrence'] | null
    /** `null` removes the Task image. */
    imageStorageId?: string | null
    occurrenceDueTime?: number
    updateAllNext?: boolean
  }
  type UpdateTaskOptions = {
    skipOccurrenceContext?: boolean
  }
  const { mutate } = useConvexMutation(api.tasks.updateForCurrentUser)

  return async (taskId: string, body: UpdateTaskPayload, options?: UpdateTaskOptions) => {
    try {
      getRequiredOrgId(orgId)
      if (!taskId) {
        throw new Error('Missing task id for update task API call')
      }
      const writeArgs = occurrenceWriteArgs(taskId)
      const resolvedTaskId = get(writeArgs, 'baseTaskId')

      const { imageStorageId, ...sanitizedBody } = omit(body, [
        'childTasks',
        'createdAt',
        'updatedAt',
        '_id',
        'id',
      ] as const)

      const args: FunctionArgs<typeof api.tasks.updateForCurrentUser> = {
        taskId: resolvedTaskId,
        ...sanitizedBody,
        ...(imageStorageId === undefined
          ? {}
          : { imageStorageId: imageStorageId === null ? null : storageIdArg(imageStorageId) }),
      }

      if (
        !options?.skipOccurrenceContext &&
        typeof sanitizedBody.occurrenceDueTime !== 'number' &&
        get(writeArgs, 'slot')
      ) {
        args.occurrenceDueTime = get(writeArgs, 'slot')
      }

      const result = await mutate(args)
      return taskFromConvexRow(result)
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
}

export function useTasks(
  orgId: MaybeRef<string | undefined>,
  teamIds?: MaybeRef<string[] | undefined>,
  extraParams?: ComputedRef<Record<string, unknown> | undefined>,
  enabled: MaybeRef<boolean> = true,
) {
  const { apiParams } = useTasksFilters()
  const shouldSkipDateFilters = computed(() => extraParams?.value?.skipDueDateFilter === true)
  const asOfMs = useQueryAsOfMs()

  const queryArgs = computed(() => {
    const params: Record<string, unknown> = {
      ...apiParams.value,
      ...extraParams?.value,
    }
    if (shouldSkipDateFilters.value) {
      delete params.afterDueDate
      delete params.beforeDueDate
    }
    const normalizedTeamIds = normalizeTeamIds(toValue(teamIds))
    if (normalizedTeamIds.length > 0) {
      params.teamIds = normalizedTeamIds
    }

    return {
      orgId: toValue(orgId),
      teamIds: params.teamIds as string[] | undefined,
      status: params.status as string | undefined,
      priorities: params.priorities as string[] | undefined,
      tagIds: params.tagIds as string[] | undefined,
      noTags: params.noTags as boolean | undefined,
      afterDueDate: params.afterDueDate as number | undefined,
      beforeDueDate: params.beforeDueDate as number | undefined,
      title: params.title as string | undefined,
      skipDueDateFilter: params.skipDueDateFilter as boolean | undefined,
      asOfMs: asOfMs.value,
    }
  })

  const { data, isPending } = useReactiveConvexQuery(api.tasks.listForCurrentUser, queryArgs, {
    enabled: computed(() => !!toValue(orgId) && toValue(enabled)),
    transform: (result) => flattenTasksForList(map(result, taskFromConvexRow)),
    onError: handleConvexError,
  })

  const tasks = computed(() => data.value ?? [])

  return {
    tasks,
    isFetchingTasks: isPending,
    isLoadingTasks: isPending,
  }
}

export function useTasksByTeamIds(
  orgId: MaybeRef<string | undefined>,
  teamIds: ComputedRef<string[]>,
  extraParams?: ComputedRef<Record<string, unknown> | undefined>,
) {
  return useTasks(orgId, teamIds, extraParams)
}

export function useTaskById(orgId: MaybeRef<string | undefined>, taskId: MaybeRef<string | undefined>) {
  const queryArgs = computed(() => {
    const resolvedTaskIdRaw = toValue(taskId)
    if (!resolvedTaskIdRaw) return { taskId: '' }
    return { taskId: get(occurrenceWriteArgs(resolvedTaskIdRaw), 'baseTaskId') }
  })

  const { data, isPending } = useReactiveConvexQuery(api.tasks.getForCurrentUser, queryArgs, {
    enabled: computed(() => !!toValue(orgId) && !!toValue(taskId)),
    onError: handleConvexError,
    transform: (result) => {
      if (!result) return undefined
      return wrapOpenedTaskLoad(result, toValue(taskId))
    },
  })

  return {
    task: computed(() => get(data.value, 'formRow')),
    seriesHead: computed(() => get(data.value, 'seriesHead')),
    isFetchingTaskById: isPending,
    isLoadingTaskById: isPending,
  }
}

export function useDeleteTask(orgId: MaybeRef<string | undefined>) {
  const { mutate } = useConvexMutation(api.tasks.deleteForCurrentUser)
  const deleteTask = async (taskId: string): Promise<TaskView> => {
    try {
      getRequiredOrgId(orgId)
      const result = await mutate(occurrenceMutationArgs(taskId))
      return taskFromConvexRow(result)
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
  return deleteTask
}

export function useArchiveTask(orgId: MaybeRef<string | undefined>) {
  const { mutate } = useConvexMutation(api.tasks.archiveForCurrentUser)
  const archiveTask = async (id: string): Promise<TaskView> => {
    try {
      getRequiredOrgId(orgId)
      const result = await mutate(occurrenceMutationArgs(id))
      return taskFromConvexRow(result)
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
  return archiveTask
}

export const usePauseSeries = () => useConvexMutation(api.tasks.pauseSeriesForCurrentUser)

export const useReenableSeries = () => useConvexMutation(api.tasks.reenableSeriesForCurrentUser)

export function useUnarchiveTask(orgId: MaybeRef<string | undefined>) {
  const { mutate } = useConvexMutation(api.tasks.unarchiveForCurrentUser)
  const unarchiveTask = async (id: string): Promise<TaskView> => {
    try {
      getRequiredOrgId(orgId)
      const writeArgs = occurrenceWriteArgs(id)
      const result = await mutate({
        taskId: get(writeArgs, 'baseTaskId'),
      })
      return taskFromConvexRow(result)
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
  return unarchiveTask
}

export function useUnarchiveScope(orgId: MaybeRef<string | undefined>, taskId: MaybeRef<string | undefined>) {
  const { data } = useReactiveConvexQuery(
    api.tasks.getUnarchiveScopeForCurrentUser,
    computed(() => {
      const org = toValue(orgId)
      const id = toValue(taskId)
      if (!org || !id) return 'skip'
      return { taskId: get(occurrenceWriteArgs(id), 'baseTaskId') }
    }),
  )

  return computed(() => data.value?.scope ?? null)
}

export function useMarkTaskAsCompleted(orgId: MaybeRef<string | undefined>) {
  const { mutate } = useConvexMutation(api.tasks.markAsCompleted)
  const mutateAsync = async (taskId: string) => {
    try {
      getRequiredOrgId(orgId)
      const result = await mutate(occurrenceMutationArgs(taskId))
      return taskFromConvexRow(result)
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
  return { mutateAsync }
}

export function useMarkTaskAsUncompleted(orgId: MaybeRef<string | undefined>) {
  const { mutate } = useConvexMutation(api.tasks.markAsUncompleted)
  const mutateAsync = async (taskId: string) => {
    try {
      getRequiredOrgId(orgId)
      const result = await mutate(occurrenceMutationArgs(taskId))
      return taskFromConvexRow(result)
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
  return { mutateAsync }
}

export function useSkipNextOccurrence(orgId: MaybeRef<string | undefined>) {
  const { mutate, isPending } = useConvexMutation(api.tasks.skipNextOccurrence)
  const mutateAsync = async (taskId: string) => {
    try {
      getRequiredOrgId(orgId)
      const result = await mutate(occurrenceMutationArgs(taskId))
      return taskFromConvexRow(result)
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
  return { mutateAsync, isPending }
}

export function useGenerateUploadUrl() {
  const { mutate } = useConvexMutation(api.tasks.generateUploadUrl)
  return async (args: Record<string, unknown>) => {
    try {
      return await mutate(args)
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
}

export function useRegisterTaskImageUpload() {
  const { mutate } = useConvexMutation(api.tasks.registerTaskImageUpload)
  return async (storageId: string) => {
    try {
      return await mutate({ storageId: storageIdArg(storageId) })
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
}

export function useGetImageUrl(
  storageId: MaybeRefOrGetter<string | undefined>,
  taskId?: MaybeRefOrGetter<string | undefined>,
) {
  const queryArgs = computed(() => {
    const id = toValue(storageId)
    const tid = taskId ? toValue(taskId) : undefined
    if (!id) return 'skip'
    return tid ? { storageId: storageIdArg(id), taskId: tid } : { storageId: storageIdArg(id) }
  })

  const { data } = useReactiveConvexQuery(api.tasks.getImageUrl, queryArgs)

  return computed(() => data.value ?? null)
}

export function useRecordTaskImageExport() {
  const { mutate } = useConvexMutation(api.tasks.recordTaskImageExport)
  return async (args: { storageId: string; taskId: string; surface: 'web' | 'mobile'; action: 'save' | 'share' }) => {
    try {
      return await mutate({ ...args, storageId: storageIdArg(args.storageId) })
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
}

export function useListTaskAttachments(taskId: MaybeRef<string | undefined>) {
  const queryArgs = computed(() => {
    const resolvedTaskIdRaw = toValue(taskId)
    if (!resolvedTaskIdRaw) return 'skip'
    return { taskId: get(occurrenceWriteArgs(resolvedTaskIdRaw), 'baseTaskId') }
  })

  const { data, isPending } = useReactiveConvexQuery(api.tasks.listTaskAttachments, queryArgs, {
    onError: handleConvexError,
  })

  return {
    attachments: computed(() => data.value ?? []),
    isLoadingAttachments: isPending,
  }
}

export function useAddTaskAttachments(orgId: MaybeRef<string | undefined>) {
  const { mutate } = useConvexMutation(api.tasks.addTaskAttachments)
  return async (taskId: string, storageIds: string[]) => {
    try {
      getRequiredOrgId(orgId)
      return await mutate({
        taskId: get(occurrenceWriteArgs(taskId), 'baseTaskId'),
        storageIds: map(storageIds, storageIdArg),
      })
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
}

export function useRemoveTaskAttachment(orgId: MaybeRef<string | undefined>) {
  const { mutate } = useConvexMutation(api.tasks.removeTaskAttachment)
  return async (taskId: string, attachmentId: string) => {
    try {
      getRequiredOrgId(orgId)
      return await mutate({
        taskId: get(occurrenceWriteArgs(taskId), 'baseTaskId'),
        // Attachment ids reach the web as plain strings; Convex's `v.id('taskAttachments')` checks them on arrival.
        attachmentId: attachmentId as Id<'taskAttachments'>,
      })
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
}

export function useRegisterTaskAttachmentUpload() {
  const { mutate } = useConvexMutation(api.tasks.registerTaskAttachmentUpload)
  return async (args: { storageId: string; contentType: string; fileName?: string; sizeBytes?: number }) => {
    try {
      return await mutate({ ...args, storageId: storageIdArg(args.storageId) })
    } catch (error) {
      handleConvexError(error)
      throw error
    }
  }
}
