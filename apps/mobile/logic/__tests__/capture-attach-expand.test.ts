import { describe, expect, it } from 'vitest'
import { map } from 'lodash'
import { type StagedTaskAttachment } from '@/logic/attachPickPresentation'
import {
  CAPTURE_ATTACH_EXPAND_PICKS,
  applyCaptureAttachExpand,
  captureAttachStripView,
  removeCaptureAttachChip,
} from '../capture/attach-expand'

function staged(overrides: Partial<StagedTaskAttachment> & Pick<StagedTaskAttachment, 'id'>): StagedTaskAttachment {
  return {
    uri: `file:///tmp/${overrides.id}`,
    contentType: 'image/jpeg',
    fileName: '',
    sizeBytes: 1,
    ...overrides,
  }
}

describe('applyCaptureAttachExpand', () => {
  it('stays expanded after pick so + remains available', () => {
    expect(applyCaptureAttachExpand(true, 'pick')).toBe(true)
    expect(applyCaptureAttachExpand(false, 'pick')).toBe(true)
  })

  it('collapses when the Capture sheet hides or freshly opens', () => {
    expect(applyCaptureAttachExpand(true, 'collapse')).toBe(false)
    expect(applyCaptureAttachExpand(false, 'collapse')).toBe(false)
  })

  it('toggles the in-sheet Camera / Photos / Files row', () => {
    expect(applyCaptureAttachExpand(false, 'toggle')).toBe(true)
    expect(applyCaptureAttachExpand(true, 'toggle')).toBe(false)
  })
})

describe('captureAttachStripView', () => {
  it('uses the shared attachment display name, not a compose-body adapter', () => {
    const view = captureAttachStripView([
      staged({ id: 'img', fileName: '', contentType: 'image/jpeg' }),
      staged({ id: 'named', fileName: 'notes.pdf', contentType: 'application/pdf' }),
      staged({ id: 'blank', fileName: '  ', contentType: 'text/plain' }),
    ])
    expect(map(view.chips, (chip) => [chip.id, chip.label, chip.isImage])).toEqual([
      ['img', 'Image', true],
      ['named', 'notes.pdf', false],
      ['blank', 'File', false],
    ])
    expect(view.showStrip).toBe(true)
  })

  it('hides the strip when nothing is staged', () => {
    expect(captureAttachStripView(undefined)).toEqual({ chips: [], showStrip: false })
    expect(captureAttachStripView([])).toEqual({ chips: [], showStrip: false })
  })
})

describe('removeCaptureAttachChip', () => {
  it('removes a staged chip without touching the rest', () => {
    const current = [staged({ id: 'keep', fileName: 'keep.jpg' }), staged({ id: 'drop', fileName: 'drop.jpg' })]
    expect(map(removeCaptureAttachChip(current, 'drop'), 'id')).toEqual(['keep'])
  })
})

describe('CAPTURE_ATTACH_EXPAND_PICKS', () => {
  it('keeps Camera, Photos, and Files as the in-sheet expand sources', () => {
    expect(map(CAPTURE_ATTACH_EXPAND_PICKS, 'source')).toEqual(['camera', 'photos', 'files'])
  })
})
