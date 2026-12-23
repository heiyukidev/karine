import { computed, nextTick, ref } from 'vue'
import { concat, drop, get, head, isNil, some } from 'lodash'

export type ConfirmDialogRequest = {
  title: string
  body: string
  destructive?: boolean
}

type ConfirmWithButtons = {
  title: string
  body: string
  buttons?: Array<{ style?: string }>
}

type PendingConfirm = {
  request: ConfirmDialogRequest
  resolve: (value: boolean) => void
}

let queue: PendingConfirm[] = []
let ignoreDismiss = false
const active = ref<PendingConfirm | null>(null)

const isDestructiveButton = (button: { style?: string }) => get(button, 'style') === 'destructive'

export function presentConfirm(request: ConfirmDialogRequest): Promise<boolean> {
  return new Promise((resolve) => {
    const pending: PendingConfirm = { request, resolve }
    if (isNil(active.value)) {
      active.value = pending
      return
    }
    queue = concat(queue, [pending])
  })
}

export function presentConfirmWithButtons(confirm: ConfirmWithButtons): Promise<boolean> {
  return presentConfirm({
    title: get(confirm, 'title'),
    body: get(confirm, 'body'),
    destructive: some(get(confirm, 'buttons'), isDestructiveButton),
  })
}

const settle = (value: boolean) => {
  const current = active.value
  if (isNil(current) || ignoreDismiss) return
  ignoreDismiss = true
  current.resolve(value)
  active.value = head(queue) ?? null
  queue = drop(queue)
  void nextTick(() => {
    ignoreDismiss = false
  })
}

export function useConfirmDialog() {
  const isOpen = computed(() => !isNil(active.value))
  const title = computed(() => get(active.value, ['request', 'title'], ''))
  const body = computed(() => get(active.value, ['request', 'body'], ''))
  const destructive = computed(() => get(active.value, ['request', 'destructive']) === true)

  return {
    isOpen,
    title,
    body,
    destructive,
    confirm: () => settle(true),
    cancel: () => settle(false),
    preventDismiss: (event: { preventDefault: () => void }) => {
      event.preventDefault()
      settle(false)
    },
  }
}
