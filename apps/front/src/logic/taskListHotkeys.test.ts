import { describe, expect, it } from 'vitest'
import {
  isModalOpen,
  nextFocusedIndex,
  shouldIgnoreHotkey,
  taskListHotkeyAction,
  type ModalQueryRoot,
} from '@/composables/useTaskListHotkeys'

describe('shouldIgnoreHotkey', () => {
  it('ignores typing targets', () => {
    expect(shouldIgnoreHotkey({ tagName: 'INPUT' })).toBe(true)
    expect(shouldIgnoreHotkey({ tagName: 'textarea' })).toBe(true)
    expect(shouldIgnoreHotkey({ tagName: 'SELECT' })).toBe(true)
    expect(shouldIgnoreHotkey({ tagName: 'DIV', isContentEditable: true })).toBe(true)
  })

  it('allows shortcuts on non-typing targets', () => {
    expect(shouldIgnoreHotkey(null)).toBe(false)
    expect(shouldIgnoreHotkey({ tagName: 'DIV' })).toBe(false)
    expect(shouldIgnoreHotkey({ tagName: 'BUTTON' })).toBe(false)
  })
})

describe('nextFocusedIndex', () => {
  it('returns null when there are no rows', () => {
    expect(nextFocusedIndex(null, 0, 1)).toBe(null)
    expect(nextFocusedIndex(0, 0, -1)).toBe(null)
  })

  it('starts at the first row on next and the last row on previous', () => {
    expect(nextFocusedIndex(null, 4, 1)).toBe(0)
    expect(nextFocusedIndex(null, 4, -1)).toBe(3)
  })

  it('moves within bounds and clamps at the ends', () => {
    expect(nextFocusedIndex(0, 3, 1)).toBe(1)
    expect(nextFocusedIndex(2, 3, -1)).toBe(1)
    expect(nextFocusedIndex(0, 3, -1)).toBe(0)
    expect(nextFocusedIndex(2, 3, 1)).toBe(2)
  })
})

describe('taskListHotkeyAction', () => {
  it('maps list shortcuts', () => {
    expect(taskListHotkeyAction({ key: 'n' })).toBe('create')
    expect(taskListHotkeyAction({ key: 'j' })).toBe('next')
    expect(taskListHotkeyAction({ key: 'ArrowDown' })).toBe('next')
    expect(taskListHotkeyAction({ key: 'k' })).toBe('prev')
    expect(taskListHotkeyAction({ key: 'ArrowUp' })).toBe('prev')
    expect(taskListHotkeyAction({ key: 'Enter' })).toBe('open')
    expect(taskListHotkeyAction({ key: 'x' })).toBe('toggleComplete')
  })

  it('ignores modified keys and unrelated keys', () => {
    expect(taskListHotkeyAction({ key: 'n', metaKey: true })).toBe(null)
    expect(taskListHotkeyAction({ key: 'j', ctrlKey: true })).toBe(null)
    expect(taskListHotkeyAction({ key: 'k', altKey: true })).toBe(null)
    expect(taskListHotkeyAction({ key: 'a' })).toBe(null)
  })
})

const queryAll =
  (nodes: Array<{ getAttribute: (name: string) => string | null }>): ModalQueryRoot['querySelectorAll'] =>
  () =>
    nodes

describe('isModalOpen', () => {
  it('is true only for an open dialog or alertdialog', () => {
    expect(isModalOpen({ querySelectorAll: queryAll([]) })).toBe(false)

    expect(isModalOpen({ querySelectorAll: queryAll([{ getAttribute: () => null }]) })).toBe(true)

    expect(
      isModalOpen({
        querySelectorAll: queryAll([{ getAttribute: (name: string) => (name === 'aria-hidden' ? 'true' : null) }]),
      }),
    ).toBe(false)

    expect(
      isModalOpen({
        querySelectorAll: queryAll([{ getAttribute: (name: string) => (name === 'data-state' ? 'closed' : null) }]),
      }),
    ).toBe(false)

    expect(
      isModalOpen({
        querySelectorAll: queryAll([
          { getAttribute: (name: string) => (name === 'data-state' ? 'closed' : null) },
          { getAttribute: () => null },
        ]),
      }),
    ).toBe(true)
  })
})
