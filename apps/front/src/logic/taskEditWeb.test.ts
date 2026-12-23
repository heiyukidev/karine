import { describe, expect, it } from 'vitest'
import {
  evaluateTaskImageSelect,
  planRemoveTaskImage,
  resolveTaskEditRouteLeave,
  taskImageFailureNotify,
  taskImageUploadTarget,
} from './taskEditWeb'

const TEN_MB = 10 * 1024 * 1024

describe('evaluateTaskImageSelect', () => {
  it('returns empty when no file is chosen', () => {
    expect(evaluateTaskImageSelect(null)).toEqual({ status: 'empty' })
    expect(evaluateTaskImageSelect(undefined)).toEqual({ status: 'empty' })
  })

  it('rejects a file over 10 MB with error copy', () => {
    expect(evaluateTaskImageSelect({ size: TEN_MB + 1, type: 'image/jpeg' })).toEqual({
      status: 'reject',
      notify: { title: 'Error', text: 'Image must be under 10 MB', type: 'error' },
    })
  })

  it('accepts a 10 MB image', () => {
    expect(evaluateTaskImageSelect({ size: TEN_MB, type: 'image/png' })).toEqual({ status: 'accept' })
  })

  it('rejects a non-image with error copy', () => {
    expect(evaluateTaskImageSelect({ size: 128, type: 'application/pdf' })).toEqual({
      status: 'reject',
      notify: { title: 'Error', text: 'Please select an image file', type: 'error' },
    })
  })
})

describe('taskImageUploadTarget', () => {
  it('persists a recipient image as a Task attachment', () => {
    expect(taskImageUploadTarget(true)).toBe('attachment')
    expect(taskImageUploadTarget(false)).toBe('taskImage')
  })
})

describe('planRemoveTaskImage', () => {
  it('clears the Task image for an owner', () => {
    expect(
      planRemoveTaskImage({
        isRecipientDelegate: false,
        storageId: 'kg2abc',
        attachments: [{ _id: 'att_1', storageId: 'kg2abc' }],
      }),
    ).toEqual({ status: 'clearTaskImage' })
  })

  it('removes the matching Task attachment for a recipient', () => {
    expect(
      planRemoveTaskImage({
        isRecipientDelegate: true,
        storageId: 'kg2abc',
        attachments: [{ _id: 'att_1', storageId: 'kg2abc' }],
      }),
    ).toEqual({ status: 'removeAttachment', attachmentId: 'att_1' })
  })

  it('fails when a recipient has no matching Task attachment', () => {
    expect(
      planRemoveTaskImage({
        isRecipientDelegate: true,
        storageId: 'kg2abc',
        attachments: [{ _id: 'att_1', storageId: 'other' }],
      }),
    ).toEqual({
      status: 'fail',
      notify: { title: 'Error', text: 'Failed to remove image', type: 'error' },
    })
  })
})

describe('taskImageFailureNotify', () => {
  it('returns upload failure copy', () => {
    expect(taskImageFailureNotify('upload')).toEqual({
      title: 'Error',
      text: 'Failed to upload image',
      type: 'error',
    })
  })
})

describe('resolveTaskEditRouteLeave', () => {
  it('proceeds when the persist navigateAway skip is armed', () => {
    expect(resolveTaskEditRouteLeave({ skipLeaveGuard: true })).toBe('proceed')
  })

  it('asks Task edit persist on leave — does not derive Recurrence-dirty', () => {
    expect(resolveTaskEditRouteLeave({ skipLeaveGuard: false })).toBe('attemptPersistLeave')
  })

  it('waits for persist navigateAway when leave is allowed', () => {
    expect(resolveTaskEditRouteLeave({ persistAllowed: true })).toBe('waitForPersistNavigate')
  })

  it('blocks navigation when persist refuses leave', () => {
    expect(resolveTaskEditRouteLeave({ persistAllowed: false })).toBe('block')
  })
})
