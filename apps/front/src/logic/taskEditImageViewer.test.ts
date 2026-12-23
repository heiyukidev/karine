import { describe, expect, it } from 'vitest'
import {
  dismissImageViewer,
  getImageViewerChrome,
  getTaskImageViewerContext,
  openTaskFromImages,
} from '@karine/task-logic/image-viewer-chrome'
import { buildTaskEditImageViewerImages, taskEditCropImageOrder } from '@/logic/taskEditImageViewer'

describe('web task edit image viewer wiring', () => {
  it('pages task images in registry order and shows Save only when canExport is true', () => {
    const images = buildTaskEditImageViewerImages({
      crop: { url: 'blob:preview', label: 'Task image', order: 0, canExport: false },
      persisted: {
        url: 'https://example.com/persisted.jpg',
        label: 'Attachment',
        order: 1,
        canExport: true,
      },
    })

    expect(images).toEqual([
      { id: 'crop', url: 'blob:preview', alt: 'Task image', canExport: false },
      { id: 'persisted', url: 'https://example.com/persisted.jpg', alt: 'Attachment', canExport: true },
    ])

    const chrome = getImageViewerChrome()
    dismissImageViewer()

    openTaskFromImages({
      taskId: 'task_1',
      images,
      storageId: 'persisted',
    })

    expect(getTaskImageViewerContext()).toEqual({ taskId: 'task_1' })
    expect(chrome.getView()).toMatchObject({
      isOpen: true,
      currentIndex: 1,
      showSave: true,
      hostKind: 'task-image',
    })

    chrome.pagePrev()
    expect(chrome.getView()).toMatchObject({
      currentIndex: 0,
      showSave: false,
    })
  })

  it('skips duplicate crop registration when the legacy image is already an attachment', () => {
    expect(taskEditCropImageOrder([{ storageId: 'kg_img', kind: 'image', fileName: 'photo.jpg' }], 'kg_img')).toBe(-1)
    expect(taskEditCropImageOrder([], 'kg_img')).toBe(0)
  })
})
