import { openTaskFromImages, type ImageViewerImage } from '@karine/task-logic/image-viewer-chrome'
import { find, map, sortBy, toPairs } from 'lodash'

export type TaskEditImageRegistryEntry = {
  url: string
  label: string
  order: number
  canExport: boolean
}

export type TaskEditImageRegistry = Record<string, TaskEditImageRegistryEntry>

export const buildTaskEditImageViewerImages = (registry: TaskEditImageRegistry): ImageViewerImage[] =>
  map(
    sortBy(
      map(toPairs(registry), ([id, entry]) => ({ id, ...entry })),
      'order',
    ),
    (entry) => ({
      id: entry.id,
      url: entry.url,
      alt: entry.label,
      canExport: entry.canExport,
    }),
  )

export const openTaskEditImageViewer = ({
  registry,
  storageId,
  taskId,
}: {
  registry: TaskEditImageRegistry
  storageId: string
  taskId: string
}): void => {
  const images = buildTaskEditImageViewerImages(registry)
  openTaskFromImages({ taskId, images, storageId })
}

export type TaskEditAttachmentImageRow = {
  storageId: string
  kind: string
  fileName?: string
}

export const taskEditCropImageOrder = (
  attachments: readonly TaskEditAttachmentImageRow[],
  legacyImageStorageId?: string | null,
): number => {
  if (!legacyImageStorageId) {
    return 0
  }
  const duplicate = find(attachments, (row) => row.storageId === legacyImageStorageId)
  return duplicate ? -1 : 0
}
