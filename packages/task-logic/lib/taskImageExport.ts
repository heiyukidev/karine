import { get, last, split } from 'lodash'

export type TaskImageExportGateInput = {
  storageId?: string | null
  url?: string | null
  localPreviewUri?: string | null
  isUploading?: boolean
}

export const canExportPersistedTaskImage = (input: TaskImageExportGateInput): boolean =>
  Boolean(get(input, 'storageId')) &&
  Boolean(get(input, 'url')) &&
  !get(input, 'localPreviewUri') &&
  !get(input, 'isUploading')

export type TaskImageExportAction = 'save' | 'share'
export type TaskImageExportSurface = 'mobile' | 'web'

export type TaskImageExportResult =
  | { status: 'skipped' }
  | { status: 'saved' }
  | { status: 'shared' }
  | { status: 'tab' }
  | { status: 'prompt_photos_settings' }
  | { status: 'sharing_unavailable' }
  | { status: 'failed' }

export type TaskImageExportNotify = {
  title: string
  text: string
  type: 'success' | 'error'
}

export type TaskImageExportPresent = {
  notify: (payload: TaskImageExportNotify) => void
  promptPhotosSettings: () => void
}

export type TaskImageExportDelivery = 'saved' | 'shared' | 'tab'

export type TaskImageExportPorts = {
  recordExport: () => Promise<void>
  exportImage: (url: string) => Promise<TaskImageExportDelivery | void>
}

export type TaskImageExportInput = {
  action: TaskImageExportAction
  imageUrl: string | null | undefined
  isPending?: boolean
  surface?: TaskImageExportSurface
  storageId?: string | null
  localPreviewUri?: string | null
  isUploading?: boolean
  taskId?: string | null
}

export type TaskImageExportAdapters = TaskImageExportPorts & TaskImageExportPresent

const SKIPPED: TaskImageExportResult = { status: 'skipped' }

const TASK_IMAGE_EXPORT_NOTIFY = {
  mobile: {
    saved: { title: 'Success', text: 'Image saved to Photos', type: 'success' as const },
    sharing_unavailable: {
      title: 'Sharing unavailable',
      text: 'Sharing is not available on this device.',
      type: 'error' as const,
    },
  },
  web: {
    saved: { title: 'Success', text: 'Image saved', type: 'success' as const },
    tab: {
      title: 'Image opened',
      text: 'Use your browser’s save option to download the image.',
      type: 'success' as const,
    },
  },
} as const

const TASK_IMAGE_EXPORT_FAILED_NOTIFY = {
  mobile: {
    save: { title: 'Error', text: 'Failed to save image. Please try again.', type: 'error' as const },
    share: { title: 'Error', text: 'Failed to share image. Please try again.', type: 'error' as const },
  },
  web: {
    save: { title: 'Error', text: 'Failed to save image', type: 'error' as const },
    share: { title: 'Error', text: 'Failed to save image', type: 'error' as const },
  },
} as const

const imageExportErrorStatus = (error: unknown): TaskImageExportResult['status'] => {
  const message = get(error, 'message')
  if (message === 'photos_permission_denied') return 'prompt_photos_settings'
  if (message === 'sharing_unavailable') return 'sharing_unavailable'
  return 'failed'
}

const resolveSuccessStatus = (
  action: TaskImageExportAction,
  delivery: TaskImageExportDelivery | void,
): TaskImageExportResult['status'] => {
  if (delivery === 'tab' || delivery === 'saved' || delivery === 'shared') return delivery
  return action === 'save' ? 'saved' : 'shared'
}

const presentTaskImageExportResult = (
  action: TaskImageExportAction,
  surface: TaskImageExportSurface,
  result: TaskImageExportResult,
  present: TaskImageExportPresent,
) => {
  if (get(result, 'status') === 'prompt_photos_settings') {
    present.promptPhotosSettings()
    return
  }
  if (get(result, 'status') === 'failed') {
    const notify = get(TASK_IMAGE_EXPORT_FAILED_NOTIFY, [surface, action])
    if (!notify) return
    present.notify(notify)
    return
  }
  const notify = get(TASK_IMAGE_EXPORT_NOTIFY, [surface, get(result, 'status')])
  if (!notify) return
  present.notify(notify)
}

const shouldSkipPersistedWebExport = (input: TaskImageExportInput): boolean =>
  !canExportPersistedTaskImage({
    storageId: get(input, 'storageId'),
    url: get(input, 'imageUrl'),
    localPreviewUri: get(input, 'localPreviewUri'),
    isUploading: get(input, 'isUploading'),
  }) || !get(input, 'taskId')

export async function runTaskImageExport(
  input: TaskImageExportInput,
  adapters: TaskImageExportAdapters,
): Promise<TaskImageExportResult> {
  const action = get(input, 'action')
  const imageUrl = get(input, 'imageUrl')
  const surface = get(input, 'surface') ?? 'mobile'
  if (get(input, 'isPending') || !imageUrl) {
    return SKIPPED
  }
  if (surface === 'web' && shouldSkipPersistedWebExport(input)) {
    return SKIPPED
  }

  let result: TaskImageExportResult

  try {
    await adapters.recordExport()
  } catch {
    result = { status: 'failed' }
    presentTaskImageExportResult(action, surface, result, adapters)
    return result
  }

  try {
    const delivery = await adapters.exportImage(imageUrl)
    result = { status: resolveSuccessStatus(action, delivery) }
  } catch (error) {
    result = { status: imageExportErrorStatus(error) }
  }

  presentTaskImageExportResult(action, surface, result, adapters)
  return result
}

const CONTENT_TYPE_EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
}

export const extensionFromContentType = (contentType: string | null | undefined): string | null => {
  if (!contentType) return null
  const normalized = contentType.split(';')[0]?.trim().toLowerCase()
  return get(CONTENT_TYPE_EXTENSION, normalized, null)
}

export const extensionFromUrl = (url: string | null | undefined): string | null => {
  if (!url) return null
  const match = url.match(/\.([a-z0-9]+)(?:\?|$)/i)
  return match?.[1]?.toLowerCase() ?? null
}

export const taskImageStorageShortId = (storageId: string): string => last(split(storageId, '/')) ?? storageId

export const buildTaskImageExportFilename = (
  storageId: string,
  options?: { contentType?: string | null; url?: string | null },
): string => {
  const shortId = taskImageStorageShortId(storageId)
  const ext = extensionFromContentType(options?.contentType) ?? extensionFromUrl(options?.url) ?? 'jpg'
  return `karine-image-${shortId}.${ext}`
}
