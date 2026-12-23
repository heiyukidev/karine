import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { expoAttachPickers } from '../attachPickExpo'

vi.mock('expo-image-picker', () => ({
  getCameraPermissionsAsync: vi.fn(),
  requestCameraPermissionsAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  getMediaLibraryPermissionsAsync: vi.fn(),
  requestMediaLibraryPermissionsAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
}))

vi.mock('expo-document-picker', () => ({
  getDocumentAsync: vi.fn(),
}))

vi.mock('expo-file-system/legacy', () => ({
  getInfoAsync: vi.fn(),
}))

describe('expoAttachPickers.pickCamera', () => {
  beforeEach(() => {
    vi.mocked(ImagePicker.getCameraPermissionsAsync).mockResolvedValue({ status: 'granted' } as Awaited<
      ReturnType<typeof ImagePicker.getCameraPermissionsAsync>
    >)
    vi.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue({ status: 'granted' } as Awaited<
      ReturnType<typeof ImagePicker.requestCameraPermissionsAsync>
    >)
  })

  it('returns camera_unavailable without throwing when launchCameraAsync rejects on simulator', async () => {
    vi.mocked(ImagePicker.launchCameraAsync).mockRejectedValue(new Error('Camera not available on simulator.'))

    await expect(expoAttachPickers.pickCamera()).resolves.toEqual({
      status: 'failed',
      reason: 'camera_unavailable',
    })
  })

  it('returns camera_unavailable for generic no-camera messages', async () => {
    vi.mocked(ImagePicker.launchCameraAsync).mockRejectedValue(new Error('No camera available'))

    await expect(expoAttachPickers.pickCamera()).resolves.toEqual({
      status: 'failed',
      reason: 'camera_unavailable',
    })
  })

  it('rethrows unrelated camera launch errors', async () => {
    vi.mocked(ImagePicker.launchCameraAsync).mockRejectedValue(new Error('Network request failed'))

    await expect(expoAttachPickers.pickCamera()).rejects.toThrow('Network request failed')
  })

  it('returns captured asset when camera succeeds', async () => {
    const asset = {
      uri: 'file:///photo.jpg',
      mimeType: 'image/jpeg',
      fileName: 'photo.jpg',
      fileSize: 1024,
    }
    vi.mocked(ImagePicker.launchCameraAsync).mockResolvedValue({
      canceled: false,
      assets: [asset],
    } as Awaited<ReturnType<typeof ImagePicker.launchCameraAsync>>)

    await expect(expoAttachPickers.pickCamera()).resolves.toEqual({
      status: 'captured',
      asset,
    })
  })

  it('returns canceled when the camera picker is dismissed', async () => {
    vi.mocked(ImagePicker.launchCameraAsync).mockResolvedValue({
      canceled: true,
      assets: null,
    })

    await expect(expoAttachPickers.pickCamera()).resolves.toEqual({ status: 'canceled' })
  })

  it('returns permission_denied when camera permission is not granted', async () => {
    vi.mocked(ImagePicker.getCameraPermissionsAsync).mockResolvedValue({ status: 'denied' } as Awaited<
      ReturnType<typeof ImagePicker.getCameraPermissionsAsync>
    >)
    vi.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue({ status: 'denied' } as Awaited<
      ReturnType<typeof ImagePicker.requestCameraPermissionsAsync>
    >)

    await expect(expoAttachPickers.pickCamera()).resolves.toEqual({
      status: 'failed',
      reason: 'permission_denied',
    })
  })
})

describe('expoAttachPickers.pickLibrary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(ImagePicker.getMediaLibraryPermissionsAsync).mockResolvedValue({ status: 'granted' } as Awaited<
      ReturnType<typeof ImagePicker.getMediaLibraryPermissionsAsync>
    >)
    vi.mocked(ImagePicker.requestMediaLibraryPermissionsAsync).mockResolvedValue({ status: 'granted' } as Awaited<
      ReturnType<typeof ImagePicker.requestMediaLibraryPermissionsAsync>
    >)
    vi.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///photo.jpg', mimeType: 'image/jpeg', fileName: 'photo.jpg', fileSize: 1024 }],
    } as Awaited<ReturnType<typeof ImagePicker.launchImageLibraryAsync>>)
  })

  it('requests OS permission when status is undetermined before launching the library', async () => {
    vi.mocked(ImagePicker.getMediaLibraryPermissionsAsync).mockResolvedValue({ status: 'undetermined' } as Awaited<
      ReturnType<typeof ImagePicker.getMediaLibraryPermissionsAsync>
    >)

    await expoAttachPickers.pickLibrary()

    expect(ImagePicker.requestMediaLibraryPermissionsAsync).toHaveBeenCalledTimes(1)
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1)
  })

  it('still launches the library when permission is denied without prompting (simulator lie)', async () => {
    vi.mocked(ImagePicker.getMediaLibraryPermissionsAsync).mockResolvedValue({
      status: 'denied',
      canAskAgain: false,
    } as Awaited<ReturnType<typeof ImagePicker.getMediaLibraryPermissionsAsync>>)

    await expoAttachPickers.pickLibrary()

    expect(ImagePicker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled()
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1)
  })

  it('returns picked assets when the library succeeds', async () => {
    const asset = {
      uri: 'file:///photo.jpg',
      mimeType: 'image/jpeg',
      fileName: 'photo.jpg',
      fileSize: 1024,
    }
    vi.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [asset],
    } as Awaited<ReturnType<typeof ImagePicker.launchImageLibraryAsync>>)

    await expect(expoAttachPickers.pickLibrary()).resolves.toEqual({
      status: 'picked',
      assets: [asset],
    })
  })

  it('returns canceled when the library picker is dismissed', async () => {
    vi.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: true,
      assets: null,
    })

    await expect(expoAttachPickers.pickLibrary()).resolves.toEqual({ status: 'canceled' })
  })

  it('returns permission_denied only after launch fails when permission stays denied', async () => {
    vi.mocked(ImagePicker.getMediaLibraryPermissionsAsync).mockResolvedValue({
      status: 'denied',
      canAskAgain: false,
    } as Awaited<ReturnType<typeof ImagePicker.getMediaLibraryPermissionsAsync>>)
    vi.mocked(ImagePicker.launchImageLibraryAsync).mockRejectedValue(new Error('Media library permission denied'))

    await expect(expoAttachPickers.pickLibrary()).resolves.toEqual({
      status: 'failed',
      reason: 'permission_denied',
    })
  })
})

describe('expoAttachPickers.pickDocument', () => {
  const documentOptions = {
    type: ['application/pdf'],
    copyToCacheDirectory: true,
    multiple: true,
  }

  it('returns canceled when the document picker is dismissed', async () => {
    vi.mocked(DocumentPicker.getDocumentAsync).mockResolvedValue({ canceled: true } as Awaited<
      ReturnType<typeof DocumentPicker.getDocumentAsync>
    >)

    await expect(expoAttachPickers.pickDocument(documentOptions)).resolves.toEqual({ canceled: true })
  })

  it('returns picked assets when files succeed', async () => {
    const assets = [
      {
        uri: 'file:///doc.pdf',
        name: 'doc.pdf',
        mimeType: 'application/pdf',
        size: 2048,
      },
    ]
    vi.mocked(DocumentPicker.getDocumentAsync).mockResolvedValue({
      canceled: false,
      assets,
    } as Awaited<ReturnType<typeof DocumentPicker.getDocumentAsync>>)

    await expect(expoAttachPickers.pickDocument(documentOptions)).resolves.toEqual({
      canceled: false,
      assets,
    })
  })
})
