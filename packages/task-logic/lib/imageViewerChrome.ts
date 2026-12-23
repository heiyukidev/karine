import { clamp, filter, findIndex, get, map, size, sortBy, startsWith, trim } from 'lodash'
import {
  runTaskImageExport,
  type TaskImageExportAction,
  type TaskImageExportDelivery,
  type TaskImageExportNotify,
  type TaskImageExportSurface,
} from './taskImageExport'

export type ImageViewerImage = {
  id: string
  url: string
  alt?: string
  canExport?: boolean
}

export type ImageViewerHostKind = 'look-only' | 'task-image'

export type ImageViewerTaskImageActions = {
  canSave: boolean
  canShare: boolean
}

export type ImageViewerTaskContext = {
  taskId: string
}

export type ImageViewerChromeOpenInput = {
  images: readonly ImageViewerImage[]
  index: number
  hostKind: ImageViewerHostKind
  taskImageActions?: ImageViewerTaskImageActions
  taskId?: string
}

export type ImageViewerExportAdapters = {
  surface: TaskImageExportSurface
  recordExport: (input: { storageId: string; taskId: string; action: TaskImageExportAction }) => Promise<void>
  exportImage: (input: {
    url: string
    storageId: string
    action: TaskImageExportAction
  }) => Promise<TaskImageExportDelivery | void>
  notify: (payload: TaskImageExportNotify) => void
  promptPhotosSettings?: () => void
}

export type ImageViewerChromeOptions = {
  exportAdapters?: ImageViewerExportAdapters | null
}

export type ImageViewerChromeView = {
  isOpen: boolean
  images: ImageViewerImage[]
  currentIndex: number
  currentImage: ImageViewerImage | null
  imageCount: number
  canPagePrev: boolean
  canPageNext: boolean
  showSave: boolean
  showShare: boolean
  showPrevChevron: boolean
  showNextChevron: boolean
  showCountHint: boolean
  isZoomed: boolean
  hostKind: ImageViewerHostKind | null
}

export type ImageViewerChrome = {
  getView: () => ImageViewerChromeView
  getTaskContext: () => ImageViewerTaskContext | null
  subscribe: (listener: () => void) => () => void
  open: (input: ImageViewerChromeOpenInput) => void
  close: () => void
  dismiss: () => void
  pagePrev: () => void
  pageNext: () => void
  setZoomed: (zoomed: boolean) => void
  rememberInvoker: (restore?: (() => void) | null) => void
  bindExport: (adapters: ImageViewerExportAdapters | null) => void
  save: () => Promise<void>
  share: () => Promise<void>
}

export type ChatAttachmentImageSource = {
  storageId: string
  kind: string
  url?: string | null
  fileName?: string
  sortOrder?: number
}

const CLOSED_VIEW: ImageViewerChromeView = {
  isOpen: false,
  images: [],
  currentIndex: 0,
  currentImage: null,
  imageCount: 0,
  canPagePrev: false,
  canPageNext: false,
  showSave: false,
  showShare: false,
  showPrevChevron: false,
  showNextChevron: false,
  showCountHint: false,
  isZoomed: false,
  hostKind: null,
}

const resolveTaskImageActions = (input: ImageViewerChromeOpenInput): ImageViewerTaskImageActions =>
  input.hostKind === 'task-image'
    ? {
        canSave: get(input.taskImageActions, 'canSave') === true,
        canShare: get(input.taskImageActions, 'canShare') === true,
      }
    : { canSave: false, canShare: false }

const resolveOpenIndex = (images: readonly ImageViewerImage[], index: number): number => {
  if (size(images) === 0) {
    return 0
  }
  return clamp(index, 0, size(images) - 1)
}

const buildView = (state: {
  isOpen: boolean
  images: ImageViewerImage[]
  currentIndex: number
  isZoomed: boolean
  hostKind: ImageViewerHostKind | null
  taskImageActions: ImageViewerTaskImageActions
}): ImageViewerChromeView => {
  if (!state.isOpen || size(state.images) === 0) {
    return CLOSED_VIEW
  }

  const imageCount = size(state.images)
  const currentIndex = resolveOpenIndex(state.images, state.currentIndex)
  const currentImage = state.images[currentIndex] ?? null
  const hasMultiple = imageCount > 1
  const canPagePrev = hasMultiple && currentIndex > 0 && !state.isZoomed
  const canPageNext = hasMultiple && currentIndex < imageCount - 1 && !state.isZoomed
  const showSave =
    state.hostKind === 'task-image' &&
    (get(currentImage, 'canExport') === true ||
      (get(currentImage, 'canExport') === undefined && state.taskImageActions.canSave))
  const showShare =
    state.hostKind === 'task-image' &&
    (get(currentImage, 'canExport') === true ||
      (get(currentImage, 'canExport') === undefined && state.taskImageActions.canShare))

  return {
    isOpen: true,
    images: state.images,
    currentIndex,
    currentImage,
    imageCount,
    canPagePrev,
    canPageNext,
    showSave,
    showShare,
    showPrevChevron: canPagePrev,
    showNextChevron: canPageNext,
    showCountHint: hasMultiple,
    isZoomed: state.isZoomed,
    hostKind: state.hostKind,
  }
}

export type TaskAttachmentImageSource = {
  storageId: string
  kind: string
  url?: string | null
  fileName?: string
  sortOrder?: number
}

export const imageViewerImagesFromTaskAttachments = (
  attachments: readonly TaskAttachmentImageSource[],
): ImageViewerImage[] =>
  map(
    sortBy(
      filter(attachments, (attachment) => attachment.kind === 'image' && Boolean(attachment.url)),
      (attachment) => attachment.sortOrder ?? 0,
    ),
    (attachment) => ({
      id: attachment.storageId,
      url: attachment.url as string,
      alt: attachment.fileName ?? 'Task image',
      canExport: true,
    }),
  )

export const imageViewerImagesFromChatAttachments = (
  attachments: readonly ChatAttachmentImageSource[],
): ImageViewerImage[] =>
  map(
    sortBy(
      filter(attachments, (attachment) => attachment.kind === 'image' && Boolean(attachment.url)),
      (attachment) => attachment.sortOrder ?? 0,
    ),
    (attachment) => ({
      id: attachment.storageId,
      url: attachment.url as string,
      alt: attachment.fileName ?? 'Image attachment',
    }),
  )

export type StagedLocalImageSource = {
  id: string
  uri: string
  fileName?: string
  contentType?: string
}

const isStagedLocalImage = (attachment: StagedLocalImageSource): boolean =>
  Boolean(get(attachment, 'uri')) && startsWith(get(attachment, 'contentType') ?? '', 'image/')

export const imageViewerImagesFromStagedLocalImages = (
  attachments: readonly StagedLocalImageSource[],
): ImageViewerImage[] =>
  map(filter(attachments, isStagedLocalImage), (attachment) => ({
    id: attachment.id,
    url: attachment.uri,
    alt: get(attachment, 'fileName') || 'Image',
  }))

const MARKDOWN_IMAGE_PATTERN = /!\[([^\]]*)\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g

export const imageViewerImagesFromMarkdown = (markdown: string): ImageViewerImage[] => {
  if (trim(markdown) === '') {
    return []
  }

  const images: ImageViewerImage[] = []
  let match: RegExpExecArray | null = null
  let index = 0

  while ((match = MARKDOWN_IMAGE_PATTERN.exec(markdown)) !== null) {
    const url = match[2]
    if (!url) {
      continue
    }
    images.push({
      id: `md-${index}`,
      url,
      alt: get(match, 1) || 'Image',
    })
    index += 1
  }

  return images
}

const CLOSED_STATE = {
  isOpen: false,
  images: [] as ImageViewerImage[],
  currentIndex: 0,
  isZoomed: false,
  hostKind: null as ImageViewerHostKind | null,
  taskImageActions: { canSave: false, canShare: false },
  taskContext: null as ImageViewerTaskContext | null,
}

const resolveTaskContext = (input: ImageViewerChromeOpenInput): ImageViewerTaskContext | null => {
  const taskId = get(input, 'taskId')
  return input.hostKind === 'task-image' && taskId ? { taskId } : null
}

export const createImageViewerChrome = (options?: ImageViewerChromeOptions): ImageViewerChrome => {
  const listeners = new Set<() => void>()
  let exportAdapters = get(options, 'exportAdapters') ?? null
  let restoreInvoker: (() => void) | null = null
  let state = { ...CLOSED_STATE }

  const notify = () => {
    listeners.forEach((listener) => listener())
  }

  const setState = (next: typeof state) => {
    state = next
    notify()
  }

  const closeViewer = () => {
    if (!state.isOpen) {
      return
    }
    const restore = restoreInvoker
    restoreInvoker = null
    setState({ ...CLOSED_STATE })
    if (restore) {
      restore()
    }
  }

  const runExport = async (action: TaskImageExportAction) => {
    const view = buildView(state)
    const allowed = action === 'save' ? view.showSave : view.showShare
    const currentImage = view.currentImage
    const taskId = get(state.taskContext, 'taskId')
    const adapters = exportAdapters
    if (!allowed || !currentImage || !taskId || !adapters) {
      return
    }

    await runTaskImageExport(
      {
        action,
        surface: adapters.surface,
        imageUrl: currentImage.url,
        storageId: currentImage.id,
        taskId,
        localPreviewUri: null,
        isUploading: false,
      },
      {
        recordExport: () =>
          adapters.recordExport({
            storageId: currentImage.id,
            taskId,
            action,
          }),
        exportImage: (url) =>
          adapters.exportImage({
            url,
            storageId: currentImage.id,
            action,
          }),
        notify: adapters.notify,
        promptPhotosSettings: adapters.promptPhotosSettings ?? (() => undefined),
      },
    )
  }

  return {
    getView: () => buildView(state),
    getTaskContext: () => state.taskContext,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    open: (input) => {
      const images = [...input.images]
      if (size(images) === 0) {
        return
      }
      setState({
        isOpen: true,
        images,
        currentIndex: resolveOpenIndex(images, input.index),
        isZoomed: false,
        hostKind: input.hostKind,
        taskImageActions: resolveTaskImageActions(input),
        taskContext: resolveTaskContext(input),
      })
    },
    close: closeViewer,
    dismiss: closeViewer,
    pagePrev: () => {
      if (!state.isOpen || state.isZoomed || state.currentIndex <= 0) {
        return
      }
      setState({
        ...state,
        currentIndex: state.currentIndex - 1,
      })
    },
    pageNext: () => {
      if (!state.isOpen || state.isZoomed || state.currentIndex >= size(state.images) - 1) {
        return
      }
      setState({
        ...state,
        currentIndex: state.currentIndex + 1,
      })
    },
    setZoomed: (zoomed) => {
      if (!state.isOpen || state.isZoomed === zoomed) {
        return
      }
      setState({
        ...state,
        isZoomed: zoomed,
      })
    },
    rememberInvoker: (restore) => {
      restoreInvoker = restore ?? null
    },
    bindExport: (adapters) => {
      exportAdapters = adapters
    },
    save: async () => {
      await runExport('save')
    },
    share: async () => {
      await runExport('share')
    },
  }
}

let sharedChrome: ImageViewerChrome | null = null

export const getImageViewerChrome = (): ImageViewerChrome => {
  if (!sharedChrome) {
    sharedChrome = createImageViewerChrome()
  }
  return sharedChrome
}

export const getTaskImageViewerContext = (): ImageViewerTaskContext | null => getImageViewerChrome().getTaskContext()

export const dismissImageViewer = (): void => {
  getImageViewerChrome().dismiss()
}

const openAtId = ({
  images,
  id,
  hostKind,
  taskId,
}: {
  images: readonly ImageViewerImage[]
  id: string
  hostKind: ImageViewerHostKind
  taskId?: string
}): void => {
  const index = findIndex(images, (image) => image.id === id)
  if (index < 0) {
    return
  }
  getImageViewerChrome().open({
    images: [...images],
    index,
    hostKind,
    taskId,
  })
}

export const openChatAttachment = (attachments: readonly ChatAttachmentImageSource[], storageId: string): void => {
  openAtId({
    images: imageViewerImagesFromChatAttachments(attachments),
    id: storageId,
    hostKind: 'look-only',
  })
}

export const openStagedLocal = ({
  attachments,
  attachmentId,
}: {
  attachments: readonly StagedLocalImageSource[]
  attachmentId: string
}): void => {
  openAtId({
    images: imageViewerImagesFromStagedLocalImages(attachments),
    id: attachmentId,
    hostKind: 'look-only',
  })
}

export const openMarkdown = ({
  markdown,
  imageId,
  restoreInvoker,
}: {
  markdown: string
  imageId: string
  restoreInvoker?: () => void
}): void => {
  if (restoreInvoker) {
    getImageViewerChrome().rememberInvoker(restoreInvoker)
  }
  openAtId({
    images: imageViewerImagesFromMarkdown(markdown),
    id: imageId,
    hostKind: 'look-only',
  })
}

export type ApplyMarkdownImageOpenInput = {
  markdown: string
  imageId?: string | null
  preventDefault?: () => void
  restoreInvoker?: () => void
}

export const applyMarkdownImageOpen = (input: ApplyMarkdownImageOpenInput): boolean => {
  const imageId = get(input, 'imageId')
  if (!imageId) {
    return false
  }
  const preventDefault = get(input, 'preventDefault')
  if (preventDefault) {
    preventDefault()
  }
  openMarkdown({
    markdown: get(input, 'markdown'),
    imageId,
    restoreInvoker: get(input, 'restoreInvoker'),
  })
  return true
}

export const openTask = ({
  taskId,
  attachments,
  storageId,
}: {
  taskId: string
  attachments: readonly TaskAttachmentImageSource[]
  storageId: string
}): void => {
  openAtId({
    images: imageViewerImagesFromTaskAttachments(attachments),
    id: storageId,
    hostKind: 'task-image',
    taskId,
  })
}

export const openTaskFromImages = ({
  taskId,
  images,
  storageId,
}: {
  taskId: string
  images: readonly ImageViewerImage[]
  storageId: string
}): void => {
  openAtId({
    images,
    id: storageId,
    hostKind: 'task-image',
    taskId,
  })
}
