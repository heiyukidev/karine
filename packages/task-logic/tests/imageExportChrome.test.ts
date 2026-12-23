import { assign } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import * as imageExportChromeExports from '../image-export-chrome'
import { canExportPersistedTaskImage, runTaskImageExport, type TaskImageExportAdapters } from '../image-export-chrome'

const IMAGE_URL = 'https://cdn.example/image.jpg'

const exportAdapters = (overrides: Partial<TaskImageExportAdapters> = {}): TaskImageExportAdapters =>
  assign(
    {
      recordExport: vi.fn(async () => undefined),
      exportImage: vi.fn(async () => undefined),
      notify: vi.fn(),
      promptPhotosSettings: vi.fn(),
    },
    overrides,
  )

describe('Task image export chrome public interface', () => {
  it('re-exports canExportPersistedTaskImage and runTaskImageExport from the kebab entry', () => {
    expect(imageExportChromeExports.canExportPersistedTaskImage).toBe(canExportPersistedTaskImage)
    expect(imageExportChromeExports.runTaskImageExport).toBe(runTaskImageExport)
  })
})

describe('canExportPersistedTaskImage', () => {
  const persistedImage = {
    storageId: 'kg2abc',
    url: 'https://cdn.example/signed.jpg',
    localPreviewUri: null as string | null,
    isUploading: false,
  }

  it('requires persisted storageId and url with no local preview', () => {
    expect(canExportPersistedTaskImage(persistedImage)).toBe(true)
    expect(canExportPersistedTaskImage(assign({}, persistedImage, { storageId: null }))).toBe(false)
    expect(canExportPersistedTaskImage(assign({}, persistedImage, { url: null }))).toBe(false)
    expect(canExportPersistedTaskImage(assign({}, persistedImage, { localPreviewUri: 'blob:preview' }))).toBe(false)
    expect(canExportPersistedTaskImage(assign({}, persistedImage, { isUploading: true }))).toBe(false)
  })
})

describe('runTaskImageExport skip', () => {
  it('skips when there is no image url and does not record, export, or present', async () => {
    const adapters = exportAdapters()
    const result = await runTaskImageExport({ action: 'save', imageUrl: null, surface: 'mobile' }, adapters)
    expect(result).toEqual({ status: 'skipped' })
    expect(adapters.recordExport).not.toHaveBeenCalled()
    expect(adapters.exportImage).not.toHaveBeenCalled()
    expect(adapters.notify).not.toHaveBeenCalled()
    expect(adapters.promptPhotosSettings).not.toHaveBeenCalled()
  })

  it('skips when already pending and does not record, export, or present', async () => {
    const adapters = exportAdapters()
    const result = await runTaskImageExport(
      { action: 'save', imageUrl: IMAGE_URL, isPending: true, surface: 'mobile' },
      adapters,
    )
    expect(result).toEqual({ status: 'skipped' })
    expect(adapters.recordExport).not.toHaveBeenCalled()
    expect(adapters.exportImage).not.toHaveBeenCalled()
    expect(adapters.notify).not.toHaveBeenCalled()
    expect(adapters.promptPhotosSettings).not.toHaveBeenCalled()
  })
})

describe('runTaskImageExport mobile', () => {
  it('records analytics before saving to photos and presents saved-to-Photos', async () => {
    const order: string[] = []
    const adapters = exportAdapters({
      recordExport: async () => {
        order.push('record')
      },
      exportImage: async (url) => {
        order.push(`export:${url}`)
      },
    })
    const result = await runTaskImageExport({ action: 'save', imageUrl: IMAGE_URL, surface: 'mobile' }, adapters)
    expect(order).toEqual(['record', `export:${IMAGE_URL}`])
    expect(result).toEqual({ status: 'saved' })
    expect(adapters.notify).toHaveBeenCalledWith({
      title: 'Success',
      text: 'Image saved to Photos',
      type: 'success',
    })
    expect(adapters.promptPhotosSettings).not.toHaveBeenCalled()
  })

  it('records analytics before sharing and does not present success', async () => {
    const order: string[] = []
    const adapters = exportAdapters({
      recordExport: async () => {
        order.push('record')
      },
      exportImage: async () => {
        order.push('export')
      },
    })
    const result = await runTaskImageExport({ action: 'share', imageUrl: IMAGE_URL, surface: 'mobile' }, adapters)
    expect(order).toEqual(['record', 'export'])
    expect(result).toEqual({ status: 'shared' })
    expect(adapters.notify).not.toHaveBeenCalled()
    expect(adapters.promptPhotosSettings).not.toHaveBeenCalled()
  })

  it('does not export when analytics recording fails and presents save failure', async () => {
    const adapters = exportAdapters({
      recordExport: async () => {
        throw new Error('mutation_failed')
      },
    })
    const result = await runTaskImageExport({ action: 'save', imageUrl: IMAGE_URL, surface: 'mobile' }, adapters)
    expect(result).toEqual({ status: 'failed' })
    expect(adapters.exportImage).not.toHaveBeenCalled()
    expect(adapters.notify).toHaveBeenCalledWith({
      title: 'Error',
      text: 'Failed to save image. Please try again.',
      type: 'error',
    })
    expect(adapters.promptPhotosSettings).not.toHaveBeenCalled()
  })

  it('prompts Photos Settings when permission is denied and does not present Share', async () => {
    const adapters = exportAdapters({
      exportImage: async () => {
        throw new Error('photos_permission_denied')
      },
    })
    const result = await runTaskImageExport({ action: 'save', imageUrl: IMAGE_URL, surface: 'mobile' }, adapters)
    expect(result).toEqual({ status: 'prompt_photos_settings' })
    expect(adapters.promptPhotosSettings).toHaveBeenCalledOnce()
    expect(adapters.notify).not.toHaveBeenCalled()
  })

  it('presents sharing unavailable after a successful record', async () => {
    const adapters = exportAdapters({
      exportImage: async () => {
        throw new Error('sharing_unavailable')
      },
    })
    const result = await runTaskImageExport({ action: 'share', imageUrl: IMAGE_URL, surface: 'mobile' }, adapters)
    expect(adapters.recordExport).toHaveBeenCalledOnce()
    expect(result).toEqual({ status: 'sharing_unavailable' })
    expect(adapters.notify).toHaveBeenCalledWith({
      title: 'Sharing unavailable',
      text: 'Sharing is not available on this device.',
      type: 'error',
    })
  })

  it('presents save failure for other export errors', async () => {
    const adapters = exportAdapters({
      exportImage: async () => {
        throw new Error('download_failed')
      },
    })
    const result = await runTaskImageExport({ action: 'save', imageUrl: IMAGE_URL, surface: 'mobile' }, adapters)
    expect(result).toEqual({ status: 'failed' })
    expect(adapters.notify).toHaveBeenCalledWith({
      title: 'Error',
      text: 'Failed to save image. Please try again.',
      type: 'error',
    })
    expect(adapters.promptPhotosSettings).not.toHaveBeenCalled()
  })

  it('presents share failure without a success alert', async () => {
    const adapters = exportAdapters({
      recordExport: async () => {
        throw new Error('mutation_failed')
      },
    })
    const result = await runTaskImageExport({ action: 'share', imageUrl: IMAGE_URL, surface: 'mobile' }, adapters)
    expect(result).toEqual({ status: 'failed' })
    expect(adapters.notify).toHaveBeenCalledWith({
      title: 'Error',
      text: 'Failed to share image. Please try again.',
      type: 'error',
    })
    expect(adapters.promptPhotosSettings).not.toHaveBeenCalled()
  })
})

describe('runTaskImageExport web', () => {
  const persistedImage = {
    action: 'save' as const,
    surface: 'web' as const,
    imageUrl: 'https://cdn.example/signed.jpg',
    storageId: 'kg2abc',
    localPreviewUri: null as string | null,
    isUploading: false,
    taskId: 'task_1',
  }

  it('skips when the export gate fails and does not record or download', async () => {
    const adapters = exportAdapters()
    const outcome = await runTaskImageExport(assign({}, persistedImage, { imageUrl: null }), adapters)
    expect(outcome).toEqual({ status: 'skipped' })
    expect(adapters.recordExport).not.toHaveBeenCalled()
    expect(adapters.exportImage).not.toHaveBeenCalled()
    expect(adapters.notify).not.toHaveBeenCalled()
  })

  it('skips a local preview even when a signed url is present', async () => {
    const adapters = exportAdapters()
    const outcome = await runTaskImageExport(assign({}, persistedImage, { localPreviewUri: 'blob:preview' }), adapters)
    expect(outcome).toEqual({ status: 'skipped' })
    expect(adapters.recordExport).not.toHaveBeenCalled()
    expect(adapters.exportImage).not.toHaveBeenCalled()
  })

  it('does not download when Task image export fails', async () => {
    const adapters = exportAdapters({
      recordExport: vi.fn(async () => {
        throw new Error('mutation_failed')
      }),
    })
    const outcome = await runTaskImageExport(persistedImage, adapters)
    expect(outcome).toEqual({ status: 'failed' })
    expect(adapters.exportImage).not.toHaveBeenCalled()
    expect(adapters.notify).toHaveBeenCalledWith({
      title: 'Error',
      text: 'Failed to save image',
      type: 'error',
    })
  })

  it('presents tab fallback copy after a successful export', async () => {
    const adapters = exportAdapters({
      exportImage: vi.fn(async () => 'tab' as const),
    })
    const outcome = await runTaskImageExport(persistedImage, adapters)
    expect(adapters.recordExport).toHaveBeenCalledOnce()
    expect(outcome).toEqual({ status: 'tab' })
    expect(adapters.notify).toHaveBeenCalledWith({
      title: 'Image opened',
      text: 'Use your browser’s save option to download the image.',
      type: 'success',
    })
  })

  it('presents saved copy after blob download', async () => {
    const adapters = exportAdapters({
      exportImage: vi.fn(async () => 'saved' as const),
    })
    const outcome = await runTaskImageExport(persistedImage, adapters)
    expect(outcome).toEqual({ status: 'saved' })
    expect(adapters.notify).toHaveBeenCalledWith({
      title: 'Success',
      text: 'Image saved',
      type: 'success',
    })
  })
})
