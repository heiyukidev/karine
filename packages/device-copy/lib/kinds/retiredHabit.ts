import { defineKind } from './kind'

/**
 * Restore and Undo were Series Habit writes. The server keeps them only as no-op stubs, so a
 * row an older bundle queued settles as accepted without a send, never as a failed save.
 */
const retired = (action: 'habitRestore' | 'habitUndo') =>
  defineKind({
    action,
    targetKind: 'task',
    intent: null,
    idRefs: ['taskId'],
    intentOf: () => null,
    decode: () => ({}),
    send: () => Promise.resolve(undefined),
  })

export const habitRestore = retired('habitRestore')
export const habitUndo = retired('habitUndo')
