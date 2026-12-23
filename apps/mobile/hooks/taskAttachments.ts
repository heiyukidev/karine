import { useMemo } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { api } from '@convex/api'
import type { Doc } from '@convex/dataModel'
import { get } from 'lodash'
import { occurrenceWriteArgs } from '@karine/types/series'

export type TaskAttachmentRow = Doc<'taskAttachments'>

export function useListTaskAttachments(taskId: string | undefined) {
  const writeArgs = useMemo(() => occurrenceWriteArgs(taskId ?? ''), [taskId])
  const baseTaskId = get(writeArgs, 'baseTaskId')
  return useQuery(api.tasks.listTaskAttachments, baseTaskId ? { taskId: baseTaskId } : 'skip')
}

export function useAddTaskAttachments() {
  return useMutation(api.tasks.addTaskAttachments)
}

export function useRemoveTaskAttachment() {
  return useMutation(api.tasks.removeTaskAttachment)
}

export function useRegisterTaskAttachmentUpload() {
  return useMutation(api.tasks.registerTaskAttachmentUpload)
}

export function useGenerateTaskAttachmentUploadUrl() {
  return useMutation(api.tasks.generateUploadUrl)
}
