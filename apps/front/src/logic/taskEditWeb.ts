import { assign, find, get, has } from 'lodash'
import { uploadAttachmentFile } from '@karine/task-logic/attachments'
import {
  canExportPersistedTaskImage,
  runTaskImageExport,
  type TaskImageExportGateInput,
  type TaskImageExportNotify,
} from '@karine/task-logic/image-export-chrome'
import type { WebTaskImageSaveResult } from './taskImageExport'

const TASK_IMAGE_MAX_BYTES = 10 * 1024 * 1024

export type TaskImageNotify = TaskImageExportNotify
export { canExportPersistedTaskImage }
export type { TaskImageExportGateInput }

export type TaskImageSelectFile = {
  size: number
  type: string
}

export type TaskImageSelectOutcome =
  | { status: 'empty' }
  | { status: 'reject'; notify: TaskImageNotify }
  | { status: 'accept' }

export type SaveTaskImageInput = TaskImageExportGateInput & {
  taskId?: string | null
}

export type SaveTaskImagePorts = {
  recordExport: (args: { storageId: string; taskId: string }) => Promise<void>
  download: (args: { url: string; storageId: string }) => Promise<{ result: WebTaskImageSaveResult }>
  notify: (payload: TaskImageNotify) => void
}

export type SaveTaskImageOutcome =
  | { status: 'skipped' }
  | { status: 'saved'; notify: TaskImageNotify }
  | { status: 'tab'; notify: TaskImageNotify }
  | { status: 'failed'; notify: TaskImageNotify }

export type TaskImageUploadTarget = 'attachment' | 'taskImage'

export type TaskImageRemoveInput = {
  isRecipientDelegate: boolean
  storageId?: string | null
  attachments: readonly { _id: string; storageId: string }[]
}

export type TaskImageRemovePlan =
  | { status: 'clearTaskImage' }
  | { status: 'removeAttachment'; attachmentId: string }
  | { status: 'fail'; notify: TaskImageNotify }

export type TaskEditRouteLeaveInput = { skipLeaveGuard: boolean } | { persistAllowed: boolean }

export type TaskEditRouteLeaveAction = 'proceed' | 'attemptPersistLeave' | 'waitForPersistNavigate' | 'block'

const errorNotify = (text: string): TaskImageNotify => assign({}, { title: 'Error', text, type: 'error' as const })

export const evaluateTaskImageSelect = (file?: TaskImageSelectFile | null): TaskImageSelectOutcome => {
  if (!file) return { status: 'empty' }
  if (get(file, 'size') > TASK_IMAGE_MAX_BYTES) {
    return { status: 'reject', notify: errorNotify('Image must be under 10 MB') }
  }
  if (!get(file, 'type')?.startsWith('image/')) {
    return { status: 'reject', notify: errorNotify('Please select an image file') }
  }
  return { status: 'accept' }
}

export const taskImageFailureNotify = (kind: 'save' | 'upload' | 'remove'): TaskImageNotify => {
  if (kind === 'save') return errorNotify('Failed to save image')
  if (kind === 'upload') return errorNotify('Failed to upload image')
  return errorNotify('Failed to remove image')
}

export const taskImageUploadTarget = (isRecipientDelegate: boolean): TaskImageUploadTarget =>
  isRecipientDelegate ? 'attachment' : 'taskImage'

export const planRemoveTaskImage = (input: TaskImageRemoveInput): TaskImageRemovePlan => {
  if (!get(input, 'isRecipientDelegate')) return { status: 'clearTaskImage' }
  const storageId = get(input, 'storageId')
  const attachment = find(get(input, 'attachments'), (row) => get(row, 'storageId') === storageId)
  if (!attachment) return { status: 'fail', notify: taskImageFailureNotify('remove') }
  return { status: 'removeAttachment', attachmentId: get(attachment, '_id') }
}

export const runSaveTaskImage = async (
  input: SaveTaskImageInput,
  ports: SaveTaskImagePorts,
): Promise<SaveTaskImageOutcome> => {
  const storageId = get(input, 'storageId')
  const url = get(input, 'url')
  const taskId = get(input, 'taskId')
  let presented: TaskImageNotify | undefined

  const result = await runTaskImageExport(
    {
      action: 'save',
      surface: 'web',
      imageUrl: url,
      storageId,
      localPreviewUri: get(input, 'localPreviewUri'),
      isUploading: get(input, 'isUploading'),
      taskId,
    },
    {
      recordExport: async () => {
        await ports.recordExport({ storageId: storageId as string, taskId: taskId as string })
      },
      exportImage: async (imageUrl) => {
        const { result: delivery } = await ports.download({ url: imageUrl, storageId: storageId as string })
        return delivery === 'tab' ? 'tab' : 'saved'
      },
      notify: (payload) => {
        presented = payload
        ports.notify(payload)
      },
      promptPhotosSettings: () => undefined,
    },
  )

  if (get(result, 'status') === 'skipped') return { status: 'skipped' }
  if (get(result, 'status') === 'tab') return { status: 'tab', notify: presented as TaskImageNotify }
  if (get(result, 'status') === 'saved') return { status: 'saved', notify: presented as TaskImageNotify }
  return { status: 'failed', notify: presented as TaskImageNotify }
}

export type TaskImageUploadFile = {
  name: string
  type: string
  size: number
  body: Blob
}

export type TaskImageUploadPorts = {
  generateUploadUrl: () => Promise<string>
  postFile: (args: { url: string; type: string; body: Blob }) => Promise<{ storageId: string }>
  registerAttachment: (args: {
    storageId: string
    contentType: string
    fileName: string
    sizeBytes: number
  }) => Promise<void>
  addAttachments: (taskId: string, storageIds: string[]) => Promise<void>
  registerTaskImage: (storageId: string) => Promise<void>
  setTaskImage: (taskId: string, storageId: string) => Promise<void>
}

export type TaskImageUploadInput = {
  file: TaskImageUploadFile
  taskId: string
  isRecipientDelegate: boolean
}

export type TaskImageUploadOutcome = { status: 'ok'; storageId: string } | { status: 'failed'; notify: TaskImageNotify }

export const runTaskImageUpload = async (
  input: TaskImageUploadInput,
  ports: TaskImageUploadPorts,
): Promise<TaskImageUploadOutcome> => {
  const file = get(input, 'file')
  const taskId = get(input, 'taskId')
  try {
    const isAttachment = taskImageUploadTarget(get(input, 'isRecipientDelegate') === true) === 'attachment'
    const storageId = await uploadAttachmentFile(
      {
        generateUrl: ports.generateUploadUrl,
        fetch: async (url) => {
          const uploaded = await ports.postFile({
            url,
            type: get(file, 'type'),
            body: get(file, 'body'),
          })
          return { ok: true, json: async () => uploaded }
        },
        register: async (args) => {
          if (isAttachment) {
            await ports.registerAttachment(args)
            return
          }
          await ports.registerTaskImage(get(args, 'storageId'))
        },
      },
      {
        uri: get(file, 'name'),
        contentType: get(file, 'type'),
        fileName: get(file, 'name'),
        sizeBytes: get(file, 'size'),
      },
    )
    if (isAttachment) {
      await ports.addAttachments(taskId, [storageId])
    } else {
      await ports.setTaskImage(taskId, storageId)
    }
    return { status: 'ok', storageId }
  } catch {
    return { status: 'failed', notify: taskImageFailureNotify('upload') }
  }
}

export const resolveTaskEditRouteLeave = (input: TaskEditRouteLeaveInput): TaskEditRouteLeaveAction => {
  if (has(input, 'persistAllowed')) {
    return get(input, 'persistAllowed') ? 'waitForPersistNavigate' : 'block'
  }
  return get(input, 'skipLeaveGuard') ? 'proceed' : 'attemptPersistLeave'
}
