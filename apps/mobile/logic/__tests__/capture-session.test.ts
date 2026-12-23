import { describe, expect, it, vi } from 'vitest'

import { reactNativeStorageUploadFetch } from '@/logic/attach/storageUpload'
import { applyCaptureOpen, canSubmitCapture, submitCaptureCreate } from '@/logic/capture/capture-session'

vi.mock('@/logic/attach/storageUpload', () => ({
  reactNativeStorageUploadFetch: vi.fn(async () => ({
    ok: true,
    json: async () => ({ storageId: 'storage-a' }),
  })),
}))

describe('capture session adapter', () => {
  it('re-exports the package session apply and submit-chrome', () => {
    expect(applyCaptureOpen).toBeTypeOf('function')
    expect(canSubmitCapture).toBeTypeOf('function')
  })

  it('injects RN storage-upload fetch when submit deps omit fetch', async () => {
    await submitCaptureCreate(
      {
        title: '',
        teamId: 'team-1',
        stagedAttachments: [
          {
            id: '1',
            uri: 'file:///tmp/a.pdf',
            contentType: 'application/pdf',
            fileName: 'a.pdf',
            sizeBytes: 10,
          },
        ],
      },
      {
        generateUrl: async () => 'https://upload.test/1',
        register: async () => undefined,
        createTask: async () => undefined,
      },
    )

    expect(reactNativeStorageUploadFetch).toHaveBeenCalled()
  })
})
