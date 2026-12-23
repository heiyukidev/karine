import { describe, expect, it } from 'vitest'
import { toastDuration } from './toast'

const undo = { label: 'Undo', run: () => {} }

describe('toastDuration', () => {
  it('keeps a plain notice 4 seconds and an error 6', () => {
    expect(toastDuration({ title: 'Link copied' })).toBe(4000)
    expect(toastDuration({ title: 'Name is required', type: 'error' })).toBe(6000)
  })

  it('keeps a toast with a button, or something shared with the User, 8 seconds', () => {
    expect(toastDuration({ title: 'Closed Work', action: undo })).toBe(8000)
    expect(toastDuration({ title: 'Reminder', actions: [undo] })).toBe(8000)
    expect(toastDuration({ title: 'Shared with you', shared: true })).toBe(8000)
  })

  it('keeps a sticky toast until it is acted on', () => {
    expect(toastDuration({ title: 'Couldn’t save', type: 'error', action: undo, sticky: true })).toBe(Infinity)
  })
})
