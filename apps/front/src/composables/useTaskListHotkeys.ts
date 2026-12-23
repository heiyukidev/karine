import {
  computed,
  onUnmounted,
  provide,
  ref,
  toValue,
  type ComputedRef,
  type InjectionKey,
  type MaybeRefOrGetter,
} from 'vue'
import { clamp, compact, findIndex, get, includes, map, some, toUpper } from 'lodash'
import { useEventListener } from '@vueuse/core'

export type TaskListHotkeyAction = 'create' | 'next' | 'prev' | 'open' | 'toggleComplete'

export type HotkeyTarget = {
  tagName?: string
  isContentEditable?: boolean
}

export type ModalQueryRoot = {
  querySelectorAll: (selector: string) => ArrayLike<{ getAttribute: (name: string) => string | null }>
}

export type VisibleTaskRow = {
  id: string | null
  visible: boolean
}

type TaskListRowHandlers = {
  open: () => void
  toggleComplete: () => void
}

export type TaskListHotkeysApi = {
  focusedTaskId: ComputedRef<string | null>
  setFocusedTaskId: (taskId: string | null) => void
  registerRow: (taskId: string, handlers: TaskListRowHandlers) => () => void
}

export const TASK_LIST_HOTKEYS_KEY: InjectionKey<TaskListHotkeysApi> = Symbol('taskListHotkeys')

const TYPING_TAGS = ['INPUT', 'TEXTAREA', 'SELECT']

export function shouldIgnoreHotkey(target: HotkeyTarget | EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false
  const tag = toUpper(get(target, 'tagName', '') as string)
  if (includes(TYPING_TAGS, tag)) return true
  return Boolean(get(target, 'isContentEditable'))
}

export function nextFocusedIndex(currentIndex: number | null, length: number, direction: 1 | -1): number | null {
  if (length <= 0) return null
  if (currentIndex === null) {
    return direction === 1 ? 0 : length - 1
  }
  return clamp(currentIndex + direction, 0, length - 1)
}

export function taskListHotkeyAction(event: {
  key: string
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
}): TaskListHotkeyAction | null {
  if (event.metaKey || event.ctrlKey || event.altKey) return null
  const key = event.key
  if (includes(['n', 'N'], key)) return 'create'
  if (includes(['j', 'J', 'ArrowDown'], key)) return 'next'
  if (includes(['k', 'K', 'ArrowUp'], key)) return 'prev'
  if (key === 'Enter') return 'open'
  if (includes(['x', 'X'], key)) return 'toggleComplete'
  return null
}

const isOpenDialog = (dialog: { getAttribute: (name: string) => string | null }) =>
  dialog.getAttribute('aria-hidden') !== 'true' && dialog.getAttribute('data-state') !== 'closed'

export function isModalOpen(root: ModalQueryRoot): boolean {
  return some(root.querySelectorAll('[role="dialog"], [role="alertdialog"]'), isOpenDialog)
}

export function visibleTaskIdsFromRows(rows: VisibleTaskRow[]): string[] {
  return compact(map(rows, (row) => (row.visible ? row.id : null)))
}

export function isElementVisible(el: HTMLElement): boolean {
  return el.getClientRects().length > 0
}

export function collectVisibleTaskRowIds(root: ParentNode): string[] {
  const nodes = root.querySelectorAll('[data-task-row]')
  return visibleTaskIdsFromRows(
    map(nodes, (node) => ({
      id: node.getAttribute('data-task-row'),
      visible: node instanceof HTMLElement && isElementVisible(node),
    })),
  )
}

export function useTaskListHotkeys(options: {
  canAddTask: MaybeRefOrGetter<boolean>
  root?: MaybeRefOrGetter<ParentNode | null | undefined>
}): TaskListHotkeysApi {
  const focusedTaskId = ref<string | null>(null)
  const rowHandlers = new Map<string, TaskListRowHandlers>()

  const setFocusedTaskId = (taskId: string | null) => {
    focusedTaskId.value = taskId
  }

  const registerRow = (taskId: string, handlers: TaskListRowHandlers) => {
    rowHandlers.set(taskId, handlers)
    return () => {
      if (rowHandlers.get(taskId) === handlers) {
        rowHandlers.delete(taskId)
      }
    }
  }

  const resolveRoot = (): ParentNode => toValue(options.root) ?? document

  const moveHighlight = (direction: 1 | -1) => {
    const ids = collectVisibleTaskRowIds(resolveRoot())
    const currentPos = focusedTaskId.value ? findIndex(ids, (id) => id === focusedTaskId.value) : -1
    const next = nextFocusedIndex(currentPos === -1 ? null : currentPos, ids.length, direction)
    focusedTaskId.value = next === null ? null : (ids[next] ?? null)
  }

  const focusCreateInput = () => {
    if (!toValue(options.canAddTask)) return
    const input = document.getElementById('new-task')
    if (!(input instanceof HTMLElement) || !isElementVisible(input)) return
    input.focus()
  }

  const onKeydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return
    if (shouldIgnoreHotkey(event.target)) return
    if (isModalOpen(document)) return

    const action = taskListHotkeyAction(event)
    if (!action) return

    if (action === 'create') {
      if (!toValue(options.canAddTask)) return
      const input = document.getElementById('new-task')
      if (!(input instanceof HTMLElement) || !isElementVisible(input)) return
      event.preventDefault()
      focusCreateInput()
      return
    }

    if (action === 'next' || action === 'prev') {
      event.preventDefault()
      moveHighlight(action === 'next' ? 1 : -1)
      return
    }

    const id = focusedTaskId.value
    if (!id) return
    const handlers = rowHandlers.get(id)
    if (!handlers) return

    if (action === 'open') {
      event.preventDefault()
      handlers.open()
      return
    }

    event.preventDefault()
    handlers.toggleComplete()
  }

  useEventListener('keydown', onKeydown)

  const api: TaskListHotkeysApi = {
    focusedTaskId: computed(() => focusedTaskId.value),
    setFocusedTaskId,
    registerRow,
  }

  provide(TASK_LIST_HOTKEYS_KEY, api)

  onUnmounted(() => {
    rowHandlers.clear()
  })

  return api
}
