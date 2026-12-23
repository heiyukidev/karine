import { assign } from 'lodash'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  Linking: { openSettings: vi.fn() },
}))

vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: '/tmp/',
  deleteAsync: vi.fn(),
  downloadAsync: vi.fn(),
}))

import { runTaskImageExport, type TaskImageExportAdapters } from '@/logic/taskImageExport'

const IMAGE_URL = 'https://cdn.example/image.jpg'

const exportAdapters = (overrides: Partial<TaskImageExportAdapters> = {}): TaskImageExportAdapters =>
  assign(
    {
      recordExport: vi.fn(async () => undefined),
      exportImage: vi.fn(async () => undefined),
      presentAlert: vi.fn(),
      promptPhotosSettings: vi.fn(),
    },
    overrides,
  )

describe('runTaskImageExport mobile adapter', () => {
  it('maps chrome present onto presentAlert for saved-to-Photos', async () => {
    const adapters = exportAdapters()
    const result = await runTaskImageExport({ action: 'save', imageUrl: IMAGE_URL }, adapters)
    expect(result).toEqual({ status: 'saved' })
    expect(adapters.presentAlert).toHaveBeenCalledWith('Success', 'Image saved to Photos')
  })

  it('skips without recording when image url is missing', async () => {
    const adapters = exportAdapters()
    const result = await runTaskImageExport({ action: 'save', imageUrl: null }, adapters)
    expect(result).toEqual({ status: 'skipped' })
    expect(adapters.recordExport).not.toHaveBeenCalled()
    expect(adapters.presentAlert).not.toHaveBeenCalled()
  })
})
