import { assign } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import {
  applyMarkdownImageOpen,
  createImageViewerChrome,
  dismissImageViewer,
  getImageViewerChrome,
  getTaskImageViewerContext,
  imageViewerImagesFromChatAttachments,
  imageViewerImagesFromStagedLocalImages,
  imageViewerImagesFromMarkdown,
  openChatAttachment,
  openMarkdown,
  openStagedLocal,
  openTask,
  openTaskFromImages,
  type ImageViewerExportAdapters,
  type ImageViewerImage,
} from '../image-viewer-chrome'

const TASK_IMAGE_URL = 'https://example.com/task.jpg'

const exportAdapters = (overrides: Partial<ImageViewerExportAdapters> = {}): ImageViewerExportAdapters =>
  assign(
    {
      surface: 'web' as const,
      recordExport: vi.fn(async () => undefined),
      exportImage: vi.fn(async () => 'saved' as const),
      notify: vi.fn(),
    },
    overrides,
  )

const images = (): ImageViewerImage[] => [
  { id: 'a', url: 'https://example.com/a.jpg', alt: 'First' },
  { id: 'b', url: 'blob:local-b', alt: 'Second' },
  { id: 'c', url: 'https://example.com/c.jpg', alt: 'Third' },
]

describe('imageViewerImagesFromChatAttachments', () => {
  it('returns image attachments with urls in on-screen order', () => {
    expect(
      imageViewerImagesFromChatAttachments([
        { storageId: 'file', kind: 'file', url: null, fileName: 'notes.txt', sortOrder: 0 },
        { storageId: 'img-2', kind: 'image', url: 'https://example.com/2.jpg', fileName: 'two.jpg', sortOrder: 2 },
        { storageId: 'img-1', kind: 'image', url: 'blob:preview', fileName: 'one.jpg', sortOrder: 1 },
        { storageId: 'img-3', kind: 'image', url: null, fileName: 'pending.jpg', sortOrder: 3 },
      ]),
    ).toEqual([
      { id: 'img-1', url: 'blob:preview', alt: 'one.jpg' },
      { id: 'img-2', url: 'https://example.com/2.jpg', alt: 'two.jpg' },
    ])
  })
})

describe('imageViewerImagesFromStagedLocalImages', () => {
  it('returns staged local images in on-screen order and skips non-images', () => {
    expect(
      imageViewerImagesFromStagedLocalImages([
        { id: 'pdf', uri: 'blob:pdf', fileName: 'notes.pdf', contentType: 'application/pdf' },
        { id: 'img-1', uri: 'blob:one', fileName: 'one.jpg', contentType: 'image/jpeg' },
        { id: 'img-2', uri: 'blob:two', fileName: 'two.jpg', contentType: 'image/png' },
        { id: 'img-3', uri: '', fileName: 'pending.jpg', contentType: 'image/jpeg' },
      ]),
    ).toEqual([
      { id: 'img-1', url: 'blob:one', alt: 'one.jpg' },
      { id: 'img-2', url: 'blob:two', alt: 'two.jpg' },
    ])
  })
})

describe('imageViewerImagesFromMarkdown', () => {
  it('returns markdown-rendered images in source order, including linked images', () => {
    expect(
      imageViewerImagesFromMarkdown(
        'Intro\n![First](https://example.com/a.jpg)\n[![Linked alt](https://example.com/b.png)](https://example.com/page)\nText',
      ),
    ).toEqual([
      { id: 'md-0', url: 'https://example.com/a.jpg', alt: 'First' },
      { id: 'md-1', url: 'https://example.com/b.png', alt: 'Linked alt' },
    ])
  })

  it('returns an empty list for blank markdown', () => {
    expect(imageViewerImagesFromMarkdown('   ')).toEqual([])
  })
})

describe('createImageViewerChrome open', () => {
  it('opens on the requested index for look-only hosts', () => {
    const chrome = createImageViewerChrome()
    chrome.open({ images: images(), index: 1, hostKind: 'look-only' })

    expect(chrome.getView()).toMatchObject({
      isOpen: true,
      currentIndex: 1,
      currentImage: { id: 'b', url: 'blob:local-b' },
      imageCount: 3,
      showSave: false,
      showShare: false,
      hostKind: 'look-only',
    })
  })

  it('does not open when the host image set is empty', () => {
    const chrome = createImageViewerChrome()
    chrome.open({ images: [], index: 0, hostKind: 'look-only' })
    expect(chrome.getView().isOpen).toBe(false)
  })

  it('shows Save only for a persisted task image host with a signed url gate', () => {
    const chrome = createImageViewerChrome()
    chrome.open({
      images: [{ id: 'task', url: 'https://example.com/task.jpg' }],
      index: 0,
      hostKind: 'task-image',
      taskImageActions: { canSave: true, canShare: false },
    })

    expect(chrome.getView()).toMatchObject({
      showSave: true,
      showShare: false,
    })
  })

  it('hides Save when the task image gate is closed', () => {
    const chrome = createImageViewerChrome()
    chrome.open({
      images: [{ id: 'task', url: 'blob:local' }],
      index: 0,
      hostKind: 'task-image',
      taskImageActions: { canSave: false, canShare: false },
    })

    expect(chrome.getView()).toMatchObject({
      showSave: false,
      showShare: false,
    })
  })

  it('pages task-image Save visibility with each image canExport flag', () => {
    const chrome = createImageViewerChrome()
    chrome.open({
      images: [
        { id: 'local', url: 'blob:local', canExport: false },
        { id: 'task', url: 'https://example.com/task.jpg', canExport: true },
      ],
      index: 0,
      hostKind: 'task-image',
    })

    expect(chrome.getView()).toMatchObject({ showSave: false, showShare: false })
    chrome.pageNext()
    expect(chrome.getView()).toMatchObject({ showSave: true, showShare: true })
  })
})

describe('createImageViewerChrome paging', () => {
  it('pages prev and next in order and stops at the ends without wrapping', () => {
    const chrome = createImageViewerChrome()
    chrome.open({ images: images(), index: 1, hostKind: 'look-only' })

    chrome.pagePrev()
    expect(chrome.getView().currentIndex).toBe(0)
    chrome.pagePrev()
    expect(chrome.getView().currentIndex).toBe(0)

    chrome.pageNext()
    expect(chrome.getView().currentIndex).toBe(1)
    chrome.pageNext()
    expect(chrome.getView().currentIndex).toBe(2)
    chrome.pageNext()
    expect(chrome.getView().currentIndex).toBe(2)
  })

  it('does not page while zoomed', () => {
    const chrome = createImageViewerChrome()
    chrome.open({ images: images(), index: 1, hostKind: 'look-only' })
    chrome.setZoomed(true)

    expect(chrome.getView()).toMatchObject({
      currentIndex: 1,
      canPagePrev: false,
      canPageNext: false,
      showPrevChevron: false,
      showNextChevron: false,
    })

    chrome.pageNext()
    chrome.pagePrev()
    expect(chrome.getView().currentIndex).toBe(1)
  })

  it('pages again after zoom is cleared', () => {
    const chrome = createImageViewerChrome()
    chrome.open({ images: images(), index: 1, hostKind: 'look-only' })
    chrome.setZoomed(true)
    chrome.setZoomed(false)

    chrome.pageNext()
    expect(chrome.getView().currentIndex).toBe(2)
  })
})

describe('createImageViewerChrome dismiss', () => {
  it('closes and resets zoom state', () => {
    const chrome = createImageViewerChrome()
    chrome.open({ images: images(), index: 0, hostKind: 'look-only' })
    chrome.setZoomed(true)
    chrome.dismiss()

    expect(chrome.getView()).toEqual({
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
    })
  })

  it('calls the restore-invoker port once when one was remembered', () => {
    const restoreInvoker = vi.fn()
    const chrome = createImageViewerChrome()
    chrome.rememberInvoker(restoreInvoker)
    chrome.open({ images: images(), index: 0, hostKind: 'look-only' })

    chrome.dismiss()
    chrome.dismiss()

    expect(restoreInvoker).toHaveBeenCalledOnce()
  })

  it('does not restore when no invoker was remembered', () => {
    const restoreInvoker = vi.fn()
    const chrome = createImageViewerChrome()
    chrome.open({ images: images(), index: 0, hostKind: 'look-only' })
    chrome.dismiss()

    expect(restoreInvoker).not.toHaveBeenCalled()
  })
})

describe('createImageViewerChrome save', () => {
  it('no-ops for look-only hosts', async () => {
    const adapters = exportAdapters()
    const chrome = createImageViewerChrome({ exportAdapters: adapters })
    chrome.open({ images: images(), index: 0, hostKind: 'look-only' })

    await chrome.save()

    expect(adapters.exportImage).not.toHaveBeenCalled()
    expect(adapters.recordExport).not.toHaveBeenCalled()
  })

  it('no-ops when showSave is false', async () => {
    const adapters = exportAdapters()
    const chrome = createImageViewerChrome({ exportAdapters: adapters })
    chrome.open({
      images: [{ id: 'task', url: TASK_IMAGE_URL, canExport: false }],
      index: 0,
      hostKind: 'task-image',
      taskId: 'task_1',
    })

    await chrome.save()

    expect(chrome.getView().showSave).toBe(false)
    expect(adapters.exportImage).not.toHaveBeenCalled()
    expect(adapters.recordExport).not.toHaveBeenCalled()
  })

  it('no-ops when task-image context is missing', async () => {
    const adapters = exportAdapters()
    const chrome = createImageViewerChrome({ exportAdapters: adapters })
    chrome.open({
      images: [{ id: 'task', url: TASK_IMAGE_URL, canExport: true }],
      index: 0,
      hostKind: 'task-image',
    })

    await chrome.save()

    expect(chrome.getView().showSave).toBe(true)
    expect(adapters.exportImage).not.toHaveBeenCalled()
    expect(adapters.recordExport).not.toHaveBeenCalled()
  })

  it('calls the export adapter once for the current task image', async () => {
    const adapters = exportAdapters()
    const chrome = createImageViewerChrome({ exportAdapters: adapters })
    chrome.open({
      images: [
        { id: 'local', url: 'blob:local', canExport: false },
        { id: 'task', url: TASK_IMAGE_URL, canExport: true },
      ],
      index: 1,
      hostKind: 'task-image',
      taskId: 'task_1',
    })

    await chrome.save()

    expect(adapters.exportImage).toHaveBeenCalledOnce()
    expect(adapters.exportImage).toHaveBeenCalledWith({
      url: TASK_IMAGE_URL,
      storageId: 'task',
      action: 'save',
    })
    expect(adapters.recordExport).toHaveBeenCalledOnce()
    expect(adapters.recordExport).toHaveBeenCalledWith({
      storageId: 'task',
      taskId: 'task_1',
      action: 'save',
    })
  })
})

describe('createImageViewerChrome share', () => {
  it('no-ops for look-only hosts', async () => {
    const adapters = exportAdapters({ surface: 'mobile' })
    const chrome = createImageViewerChrome({ exportAdapters: adapters })
    chrome.open({ images: images(), index: 0, hostKind: 'look-only' })

    await chrome.share()

    expect(adapters.exportImage).not.toHaveBeenCalled()
    expect(adapters.recordExport).not.toHaveBeenCalled()
  })

  it('no-ops when showShare is false', async () => {
    const adapters = exportAdapters({ surface: 'mobile' })
    const chrome = createImageViewerChrome({ exportAdapters: adapters })
    chrome.open({
      images: [{ id: 'task', url: TASK_IMAGE_URL, canExport: false }],
      index: 0,
      hostKind: 'task-image',
      taskId: 'task_1',
    })

    await chrome.share()

    expect(chrome.getView().showShare).toBe(false)
    expect(adapters.exportImage).not.toHaveBeenCalled()
  })

  it('no-ops when share was never injected', async () => {
    const chrome = createImageViewerChrome()
    chrome.open({
      images: [{ id: 'task', url: TASK_IMAGE_URL, canExport: true }],
      index: 0,
      hostKind: 'task-image',
      taskId: 'task_1',
    })

    await chrome.share()
    expect(chrome.getView().showShare).toBe(true)
  })

  it('calls the export adapter once for the current task image', async () => {
    const adapters = exportAdapters({
      surface: 'mobile',
      exportImage: vi.fn(async () => 'shared' as const),
    })
    const chrome = createImageViewerChrome({ exportAdapters: adapters })
    chrome.open({
      images: [{ id: 'task', url: TASK_IMAGE_URL, canExport: true }],
      index: 0,
      hostKind: 'task-image',
      taskId: 'task_1',
    })

    await chrome.share()

    expect(adapters.exportImage).toHaveBeenCalledOnce()
    expect(adapters.exportImage).toHaveBeenCalledWith({
      url: TASK_IMAGE_URL,
      storageId: 'task',
      action: 'share',
    })
    expect(adapters.recordExport).toHaveBeenCalledOnce()
    expect(adapters.recordExport).toHaveBeenCalledWith({
      storageId: 'task',
      taskId: 'task_1',
      action: 'share',
    })
  })
})

describe('applyMarkdownImageOpen', () => {
  it('prevents default, opens look-only, and restores the invoker on dismiss', () => {
    dismissImageViewer()
    const preventDefault = vi.fn()
    const restoreInvoker = vi.fn()

    expect(
      applyMarkdownImageOpen({
        markdown: '![First](https://example.com/a.jpg)\n![Second](https://example.com/b.png)',
        imageId: 'md-1',
        preventDefault,
        restoreInvoker,
      }),
    ).toBe(true)
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(getImageViewerChrome().getView()).toMatchObject({
      isOpen: true,
      currentIndex: 1,
      currentImage: { id: 'md-1', url: 'https://example.com/b.png' },
      hostKind: 'look-only',
      showSave: false,
    })

    getImageViewerChrome().dismiss()
    expect(restoreInvoker).toHaveBeenCalledOnce()
  })

  it('no-ops when imageId is missing', () => {
    dismissImageViewer()
    const preventDefault = vi.fn()

    expect(
      applyMarkdownImageOpen({
        markdown: '![First](https://example.com/a.jpg)',
        imageId: null,
        preventDefault,
      }),
    ).toBe(false)
    expect(preventDefault).not.toHaveBeenCalled()
    expect(getImageViewerChrome().getView().isOpen).toBe(false)
  })
})

describe('createImageViewerChrome subscribe', () => {
  it('notifies listeners when the view changes', () => {
    const chrome = createImageViewerChrome()
    let count = 0
    const unsubscribe = chrome.subscribe(() => {
      count += 1
    })

    chrome.open({ images: images(), index: 0, hostKind: 'look-only' })
    chrome.pageNext()
    unsubscribe()
    chrome.pageNext()

    expect(count).toBe(2)
  })
})

describe('openChatAttachment', () => {
  it('opens look-only Image viewer on the tapped chat attachment without Save/Share', () => {
    dismissImageViewer()

    openChatAttachment(
      [
        { storageId: 'img-a', kind: 'image', fileName: 'a.jpg', sortOrder: 0, url: 'file:///preview-a' },
        { storageId: 'img-b', kind: 'image', fileName: 'b.jpg', sortOrder: 1, url: 'https://example.com/b.jpg' },
      ],
      'img-b',
    )

    expect(getTaskImageViewerContext()).toBeNull()
    expect(getImageViewerChrome().getView()).toMatchObject({
      isOpen: true,
      currentIndex: 1,
      currentImage: { id: 'img-b', url: 'https://example.com/b.jpg' },
      showSave: false,
      showShare: false,
      hostKind: 'look-only',
    })
  })

  it('does not open Image viewer for attachments without a url', () => {
    dismissImageViewer()

    openChatAttachment(
      [{ storageId: 'img-pending', kind: 'image', fileName: 'pending.jpg', sortOrder: 0, url: null }],
      'img-pending',
    )

    expect(getImageViewerChrome().getView().isOpen).toBe(false)
  })
})

describe('openStagedLocal', () => {
  it('opens look-only Image viewer for staged composer or Capture strip images', () => {
    dismissImageViewer()

    openStagedLocal({
      attachments: [
        { id: 'img-a', uri: 'file:///a.jpg', contentType: 'image/jpeg', fileName: 'a.jpg' },
        { id: 'pdf', uri: 'file:///notes.pdf', contentType: 'application/pdf', fileName: 'notes.pdf' },
        { id: 'img-b', uri: 'file:///b.png', contentType: 'image/png', fileName: 'b.png' },
      ],
      attachmentId: 'img-b',
    })

    expect(getTaskImageViewerContext()).toBeNull()
    expect(getImageViewerChrome().getView()).toMatchObject({
      isOpen: true,
      currentIndex: 1,
      currentImage: { id: 'img-b', url: 'file:///b.png', alt: 'b.png' },
      showSave: false,
      showShare: false,
      hostKind: 'look-only',
    })
  })
})

describe('openMarkdown', () => {
  it('opens look-only Image viewer for markdown-rendered images in that body only', () => {
    dismissImageViewer()

    openMarkdown({
      markdown: '![First](https://example.com/a.jpg)\n[![Linked](https://example.com/b.png)](https://example.com/page)',
      imageId: 'md-1',
    })

    expect(getTaskImageViewerContext()).toBeNull()
    expect(getImageViewerChrome().getView()).toMatchObject({
      isOpen: true,
      currentIndex: 1,
      currentImage: { id: 'md-1', url: 'https://example.com/b.png', alt: 'Linked' },
      showSave: false,
      showShare: false,
      hostKind: 'look-only',
    })

    getImageViewerChrome().pagePrev()
    expect(getImageViewerChrome().getView()).toMatchObject({ currentIndex: 0 })
    getImageViewerChrome().pagePrev()
    expect(getImageViewerChrome().getView()).toMatchObject({ currentIndex: 0 })
  })
})

describe('openTaskFromImages', () => {
  it('opens task-image Image viewer with Save and Share for persisted images', () => {
    dismissImageViewer()

    openTaskFromImages({
      taskId: 'task_1',
      storageId: 'img-b',
      images: [
        { id: 'img-a', url: 'https://example.com/a.jpg', alt: 'First', canExport: true },
        { id: 'img-b', url: 'https://example.com/b.jpg', alt: 'Second', canExport: true },
      ],
    })

    expect(getTaskImageViewerContext()).toEqual({ taskId: 'task_1' })
    expect(getImageViewerChrome().getView()).toMatchObject({
      isOpen: true,
      currentIndex: 1,
      hostKind: 'task-image',
      showSave: true,
      showShare: true,
    })
  })

  it('hides Save and Share when the current task image is not exportable', () => {
    dismissImageViewer()

    openTaskFromImages({
      taskId: 'task_1',
      storageId: 'img-local',
      images: [{ id: 'img-local', url: 'file:///preview', alt: 'Pending', canExport: false }],
    })

    expect(getImageViewerChrome().getView()).toMatchObject({
      showSave: false,
      showShare: false,
    })
  })
})

describe('openTask', () => {
  it('opens task-image Image viewer from task attachments on the tapped storage id', () => {
    dismissImageViewer()

    openTask({
      taskId: 'task_2',
      storageId: 'img-b',
      attachments: [
        { storageId: 'img-a', kind: 'image', url: 'https://example.com/a.jpg', fileName: 'a.jpg', sortOrder: 0 },
        { storageId: 'img-b', kind: 'image', url: 'https://example.com/b.jpg', fileName: 'b.jpg', sortOrder: 1 },
      ],
    })

    expect(getTaskImageViewerContext()).toEqual({ taskId: 'task_2' })
    expect(getImageViewerChrome().getView()).toMatchObject({
      isOpen: true,
      currentIndex: 1,
      currentImage: { id: 'img-b', url: 'https://example.com/b.jpg', alt: 'b.jpg' },
      hostKind: 'task-image',
      showSave: true,
      showShare: true,
    })
  })
})
