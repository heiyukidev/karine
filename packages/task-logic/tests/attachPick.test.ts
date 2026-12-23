import { map, times } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import {
  CAMERA_UNAVAILABLE_MESSAGE,
  pick,
  view,
  type AttachPickers,
  type AttachStorageUploadFetch,
} from '../attachments'

const CAP = 10
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024

const unusedCamera: AttachPickers['pickCamera'] = async () => {
  throw new Error('camera picker should not launch')
}

const unusedLibrary: AttachPickers['pickLibrary'] = async () => {
  throw new Error('photos picker should not launch')
}

const unusedDocument: AttachPickers['pickDocument'] = async () => {
  throw new Error('files picker should not launch')
}

const getFileInfo: AttachPickers['getFileInfo'] = async () => ({ exists: true, size: 100 })

const makeStaged = (index: number) => ({
  id: String(index),
  uri: `file:///tmp/${index}.jpg`,
  contentType: 'image/jpeg',
  fileName: `${index}.jpg`,
  sizeBytes: 100,
})

function jpegAsset(name: string, size = 100) {
  return {
    uri: `file:///tmp/${name}`,
    mimeType: 'image/jpeg',
    fileName: name,
    fileSize: size,
  }
}

function fakePickers(overrides: Partial<AttachPickers> = {}): AttachPickers {
  return {
    pickCamera: overrides.pickCamera ?? unusedCamera,
    pickLibrary: overrides.pickLibrary ?? unusedLibrary,
    pickDocument: overrides.pickDocument ?? unusedDocument,
    getFileInfo: overrides.getFileInfo ?? getFileInfo,
  }
}

const okFetch: AttachStorageUploadFetch = async () => ({
  ok: true,
  json: async () => ({ storageId: 'storage-1' }),
})

const failFetch: AttachStorageUploadFetch = async () => {
  throw new Error('attachment_upload_failed')
}

const rejectFetch: AttachStorageUploadFetch = async () => ({
  ok: false,
  json: async () => ({}),
})

describe('pick stage', () => {
  it('applies next and toasts rejected notes', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    const cameraPermissionAlert = vi.fn()
    const photosSettings = vi.fn()
    await pick('photos', {
      commit: 'stage',
      current: [],
      applyNext,
      createId: () => 'att-1',
      pickers: fakePickers({
        pickLibrary: async () => ({
          status: 'picked',
          assets: [
            jpegAsset('photo.jpg'),
            { uri: 'file:///tmp/bad.zip', mimeType: 'application/zip', fileName: 'bad.zip', fileSize: 100 },
          ],
        }),
      }),
      toast,
      cameraPermissionAlert,
      photosSettings,
    })
    expect(applyNext).toHaveBeenCalledWith([
      {
        id: 'att-1',
        uri: 'file:///tmp/photo.jpg',
        contentType: 'image/jpeg',
        fileName: 'photo.jpg',
        sizeBytes: 100,
      },
    ])
    expect(toast).toHaveBeenCalledWith('That file type is not supported. Use images, PDF, or text files.')
    expect(cameraPermissionAlert).not.toHaveBeenCalled()
    expect(photosSettings).not.toHaveBeenCalled()
  })

  it('alerts camera permission and does not toast', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    const cameraPermissionAlert = vi.fn()
    await pick('camera', {
      commit: 'stage',
      current: [],
      applyNext,
      pickers: fakePickers({
        pickCamera: async () => ({ status: 'failed', reason: 'permission_denied' }),
      }),
      toast,
      cameraPermissionAlert,
    })
    expect(cameraPermissionAlert).toHaveBeenCalledOnce()
    expect(applyNext).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
  })

  it('prompts photos settings when library permission is denied', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    const photosSettings = vi.fn()
    await pick('photos', {
      commit: 'stage',
      current: [],
      applyNext,
      pickers: fakePickers({
        pickLibrary: async () => ({ status: 'failed', reason: 'permission_denied' }),
      }),
      toast,
      photosSettings,
    })
    expect(photosSettings).toHaveBeenCalledOnce()
    expect(applyNext).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
  })

  it('toasts camera unavailable copy', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    const cameraPermissionAlert = vi.fn()
    await pick('camera', {
      commit: 'stage',
      current: [],
      applyNext,
      pickers: fakePickers({
        pickCamera: async () => ({ status: 'failed', reason: 'camera_unavailable' }),
      }),
      toast,
      cameraPermissionAlert,
    })
    expect(toast).toHaveBeenCalledWith(CAMERA_UNAVAILABLE_MESSAGE)
    expect(cameraPermissionAlert).not.toHaveBeenCalled()
  })

  it('does not present when the picker is canceled', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    const cameraPermissionAlert = vi.fn()
    const photosSettings = vi.fn()
    await pick('camera', {
      commit: 'stage',
      current: [],
      applyNext,
      pickers: fakePickers({
        pickCamera: async () => ({ status: 'canceled' }),
      }),
      toast,
      cameraPermissionAlert,
      photosSettings,
    })
    expect(applyNext).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
    expect(cameraPermissionAlert).not.toHaveBeenCalled()
    expect(photosSettings).not.toHaveBeenCalled()
  })

  it('toasts max attachments when already at cap', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    const pickLibrary = vi.fn(unusedLibrary)
    const current = times(CAP, makeStaged)
    await pick('photos', {
      commit: 'stage',
      current,
      applyNext,
      pickers: fakePickers({ pickLibrary }),
      toast,
    })
    expect(toast).toHaveBeenCalledWith('You can attach up to 10 files per task.')
    expect(pickLibrary).not.toHaveBeenCalled()
    expect(applyNext).not.toHaveBeenCalled()
  })

  it('blocks files at cap without launching the picker', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    const pickDocument = vi.fn(unusedDocument)
    await pick('files', {
      commit: 'stage',
      current: times(CAP, makeStaged),
      applyNext,
      pickers: fakePickers({ pickDocument }),
      toast,
    })
    expect(pickDocument).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith('You can attach up to 10 files per task.')
    expect(applyNext).not.toHaveBeenCalled()
  })

  it('still launches camera at cap, then toasts max attachments', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    const pickCamera = vi.fn<AttachPickers['pickCamera']>(async () => ({
      status: 'captured',
      asset: jpegAsset('over.jpg'),
    }))
    const current = times(CAP, makeStaged)
    await pick('camera', {
      commit: 'stage',
      current,
      applyNext,
      pickers: fakePickers({ pickCamera }),
      toast,
    })
    expect(pickCamera).toHaveBeenCalledOnce()
    expect(toast).toHaveBeenCalledWith('You can attach up to 10 files per task.')
  })

  it('does not present when the files picker is canceled', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    await pick('files', {
      commit: 'stage',
      current: [],
      applyNext,
      pickers: fakePickers({
        pickDocument: async () => ({ canceled: true }),
      }),
      toast,
    })
    expect(applyNext).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
  })

  it('continues past type_not_allowed then stops at cap during multi-pick', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    const current = times(CAP - 1, makeStaged)
    await pick('photos', {
      commit: 'stage',
      current,
      applyNext,
      createId: () => '9',
      pickers: fakePickers({
        pickLibrary: async () => ({
          status: 'picked',
          assets: [
            { uri: 'file:///tmp/bad.zip', mimeType: 'application/zip', fileName: 'bad.zip', fileSize: 100 },
            jpegAsset('9.jpg'),
            jpegAsset('10.jpg'),
          ],
        }),
      }),
      toast,
    })
    expect(applyNext).toHaveBeenCalledOnce()
    expect(applyNext.mock.calls[0]?.[0]).toHaveLength(CAP)
    expect(applyNext.mock.calls[0]?.[0]?.[CAP - 1]?.id).toBe('9')
    expect(toast).toHaveBeenCalledWith('That file type is not supported. Use images, PDF, or text files.')
    expect(toast).toHaveBeenCalledWith('You can attach up to 10 files per task.')
  })

  it('toasts size_unknown when file info cannot be determined', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    await pick('files', {
      commit: 'stage',
      current: [],
      applyNext,
      pickers: fakePickers({
        getFileInfo: async () => ({ exists: true, size: 0 }),
        pickDocument: async () => ({
          canceled: false,
          assets: [{ uri: 'file:///tmp/missing.jpg', mimeType: 'image/jpeg', name: 'missing.jpg' }],
        }),
      }),
      toast,
    })
    expect(applyNext).toHaveBeenCalledWith([])
    expect(toast).toHaveBeenCalledWith(
      'Could not verify this file size. Try picking it again or choose a different file.',
    )
  })

  it('passes selectionLimit to the photos picker when under cap', async () => {
    const pickLibrary = vi.fn<AttachPickers['pickLibrary']>(async () => ({ status: 'canceled' }))
    await pick('photos', {
      commit: 'stage',
      current: times(7, makeStaged),
      applyNext: vi.fn(),
      pickers: fakePickers({ pickLibrary }),
    })
    expect(pickLibrary).toHaveBeenCalledWith(
      expect.objectContaining({
        allowsMultipleSelection: true,
        selectionLimit: 3,
      }),
    )
  })

  it('skips the picker while the launch lock is held', async () => {
    const pickLibrary = vi.fn(unusedLibrary)
    const applyNext = vi.fn()
    const setLaunching = vi.fn()
    await pick('photos', {
      commit: 'stage',
      current: [],
      applyNext,
      pickers: fakePickers({ pickLibrary }),
      lock: { isLaunching: true, setLaunching },
    })
    expect(pickLibrary).not.toHaveBeenCalled()
    expect(setLaunching).not.toHaveBeenCalled()
    expect(applyNext).not.toHaveBeenCalled()
  })

  it('arms and clears the launch lock around a pick', async () => {
    const setLaunching = vi.fn()
    const applyNext = vi.fn()
    await pick('camera', {
      commit: 'stage',
      current: [],
      applyNext,
      createId: () => 'att-1',
      pickers: fakePickers({
        pickCamera: async () => ({ status: 'captured', asset: jpegAsset('shot.jpg') }),
      }),
      lock: { isLaunching: false, setLaunching },
    })
    expect(setLaunching.mock.calls).toEqual([[true], [false]])
    expect(applyNext).toHaveBeenCalledOnce()
  })

  it('normalizes image/jpg to image/jpeg when staging', async () => {
    const applyNext = vi.fn()
    await pick('camera', {
      commit: 'stage',
      current: [],
      applyNext,
      createId: () => 'att-1',
      pickers: fakePickers({
        pickCamera: async () => ({
          status: 'captured',
          asset: { uri: 'file:///tmp/shot.jpg', mimeType: 'image/jpg', fileName: 'shot.jpg', fileSize: 100 },
        }),
      }),
    })
    expect(applyNext.mock.calls[0]?.[0]?.[0]?.contentType).toBe('image/jpeg')
  })

  it('accepts heif, markdown, csv, json, and pdf inferred from filename', async () => {
    const applyNext = vi.fn()
    await pick('files', {
      commit: 'stage',
      current: [],
      applyNext,
      createId: () => crypto.randomUUID(),
      pickers: fakePickers({
        pickDocument: async () => ({
          canceled: false,
          assets: [
            { uri: 'file:///tmp/shot.heif', mimeType: 'image/heif', name: 'shot.heif', size: 100 },
            { uri: 'file:///tmp/notes.md', name: 'notes.md', size: 100 },
            { uri: 'file:///tmp/data.csv', name: 'data.csv', size: 100 },
            { uri: 'file:///tmp/config.json', name: 'config.json', size: 100 },
            { uri: 'file:///tmp/notes.pdf', name: 'notes.pdf', size: 100 },
          ],
        }),
      }),
    })
    expect(map(applyNext.mock.calls[0]?.[0], 'contentType')).toEqual([
      'image/heif',
      'text/markdown',
      'text/csv',
      'application/json',
      'application/pdf',
    ])
  })

  it('toasts when a staged file is over 10 MiB', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    await pick('camera', {
      commit: 'stage',
      current: [],
      applyNext,
      pickers: fakePickers({
        pickCamera: async () => ({
          status: 'captured',
          asset: jpegAsset('huge.jpg', MAX_ATTACHMENT_BYTES + 1),
        }),
      }),
      toast,
    })
    expect(applyNext).toHaveBeenCalledWith([])
    expect(toast).toHaveBeenCalledWith('Each file must be 10 MB or smaller.')
  })
})

describe('pick persist', () => {
  it('does not apply next after a successful persist-on-pick', async () => {
    const afterUpload = vi.fn(async () => undefined)
    const toast = vi.fn()
    const fetch = vi.fn(okFetch)
    const register = vi.fn()
    await pick('camera', {
      commit: 'persist',
      currentCount: 0,
      generateUrl: async () => 'https://upload.test',
      register,
      fetch,
      afterUpload,
      pickers: fakePickers({
        pickCamera: async () => ({ status: 'captured', asset: jpegAsset('shot.jpg') }),
      }),
      toast,
    })
    expect(afterUpload).toHaveBeenCalledWith('storage-1')
    expect(register).toHaveBeenCalledWith({
      storageId: 'storage-1',
      contentType: 'image/jpeg',
      fileName: 'shot.jpg',
      sizeBytes: 100,
    })
    expect(toast).not.toHaveBeenCalled()
  })

  it('toasts persist failures without applying next', async () => {
    const afterUpload = vi.fn(async () => undefined)
    const toast = vi.fn()
    const register = vi.fn()
    await pick('photos', {
      commit: 'persist',
      currentCount: 0,
      generateUrl: async () => 'https://upload.test',
      register,
      fetch: failFetch,
      afterUpload,
      pickers: fakePickers({
        pickLibrary: async () => ({
          status: 'picked',
          assets: [jpegAsset('1.jpg'), jpegAsset('2.jpg')],
        }),
      }),
      toast,
    })
    expect(afterUpload).not.toHaveBeenCalled()
    expect(register).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith('Could not upload an attachment. Check your connection and try again.')
  })

  it('does not register when fetch returns not ok', async () => {
    const afterUpload = vi.fn(async () => undefined)
    const toast = vi.fn()
    const register = vi.fn()
    await pick('camera', {
      commit: 'persist',
      currentCount: 0,
      generateUrl: async () => 'https://upload.test',
      register,
      fetch: rejectFetch,
      afterUpload,
      pickers: fakePickers({
        pickCamera: async () => ({ status: 'captured', asset: jpegAsset('shot.jpg') }),
      }),
      toast,
    })
    expect(register).not.toHaveBeenCalled()
    expect(afterUpload).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith('Could not upload an attachment. Check your connection and try again.')
  })
})

describe('pick size reject', () => {
  it('stops remaining files assets after a size reject', async () => {
    const applyNext = vi.fn()
    const toast = vi.fn()
    await pick('files', {
      commit: 'stage',
      current: [],
      applyNext,
      createId: () => 'ok',
      toast,
      pickers: fakePickers({
        pickDocument: async () => ({
          canceled: false,
          assets: [
            { uri: 'file:///tmp/ok.jpg', mimeType: 'image/jpeg', name: 'ok.jpg', size: 100 },
            { uri: 'file:///tmp/huge.jpg', mimeType: 'image/jpeg', name: 'huge.jpg', size: MAX_ATTACHMENT_BYTES + 1 },
            { uri: 'file:///tmp/after.jpg', mimeType: 'image/jpeg', name: 'after.jpg', size: 100 },
          ],
        }),
      }),
    })
    expect(applyNext.mock.calls[0]?.[0]).toHaveLength(1)
    expect(toast).toHaveBeenCalledWith('Each file must be 10 MB or smaller.')
  })
})

describe('view', () => {
  it('returns remaining slots and labels for staged Capture attachments', () => {
    const census = view({ staged: times(7, makeStaged) })
    expect(census.currentCount).toBe(7)
    expect(census.remainingSlots).toBe(3)
    expect(census.canAddMore).toBe(true)
    expect(census.label({ fileName: 'shot.jpg', contentType: 'image/jpeg', kind: 'image' })).toBe('shot.jpg')
    expect(census.label({ fileName: '  ', contentType: 'image/png', kind: 'file' })).toBe('Image')
    expect(census.label({ fileName: '', contentType: 'application/pdf', kind: 'file' })).toBe('PDF')
    expect(census.label({ fileName: '', contentType: 'text/plain', kind: 'file' })).toBe('File')
  })

  it('returns orphan identity and effective count for Task edit attachments', () => {
    const census = view({
      attachments: [{ storageId: 'file-1', fileName: 'notes.pdf', contentType: 'application/pdf', kind: 'file' }],
      legacyImageStorageId: 'legacy-image',
    })
    expect(census.currentCount).toBe(2)
    expect(census.canAddMore).toBe(true)
    expect(census.orphanImageStorageId).toBe('legacy-image')
    expect(census.label({ fileName: 'notes.pdf', contentType: 'application/pdf', kind: 'file' })).toBe('notes.pdf')
  })

  it('does not treat a legacy image already in the list as an orphan', () => {
    const census = view({
      attachments: [{ storageId: 'legacy-image', fileName: 'shot.jpg', contentType: 'image/jpeg', kind: 'image' }],
      legacyImageStorageId: 'legacy-image',
    })
    expect(census.orphanImageStorageId).toBeUndefined()
    expect(census.currentCount).toBe(1)
  })
})
