import { createToastManager } from 'reka-ui'

export type ToastType = 'success' | 'error'

/** A button on the toast, such as Undo. Pressing it runs `run` and closes the toast. */
export type ToastAction = { label: string; run: () => void }

/** What a call site asks to show. A toast with only a `title` reads as one line. */
export type ToastInput = {
  /** A toast with a fixed id replaces itself when shown again (one Reminder, one app update) instead of decking twice. */
  id?: string
  title?: string
  text?: string
  type?: ToastType
  action?: ToastAction
  /** More than one button, as a Reminder's Open · Done. Shown after `action`. */
  actions?: ToastAction[]
  /** What clicking the toast's body does, as a Reminder's Open. */
  open?: () => void
  /** A Task, List or Contact invite from someone else: it stays as long as a toast with Undo. */
  shared?: boolean
  /** Stays until acted on or dismissed: a failed write with Retry, a Reminder, a new version of the app. */
  sticky?: boolean
}

/** What `ToastStack` reads off a toast besides its title and text. */
export type ToastData = { actions: ToastAction[]; open?: () => void }

/** The app's one toast deck. `ToastHost` in `App.vue` hands it to Reka UI's `ToastProvider`. */
export const toastManager = createToastManager<ToastData>()

/**
 * How long a toast stays (Web GLOSSARY § Toast): a plain notice 4 seconds; one with a button or something shared
 * with the User 8; an error with no button 6, since it usually asks the reader to do something; a sticky one
 * until acted on. Hovering or focusing the deck pauses them all.
 */
export function toastDuration(input: ToastInput): number {
  if (input.sticky) return Number.POSITIVE_INFINITY
  if (input.action || input.actions?.length || input.shared) return 8000
  return input.type === 'error' ? 6000 : 4000
}

let toastCount = 0

export function notify(input: ToastInput): string {
  const actions = [...(input.action ? [input.action] : []), ...(input.actions ?? [])]
  return toastManager.add({
    id: input.id ?? `toast:${++toastCount}`,
    title: input.title,
    description: input.text,
    status: input.type,
    type: input.type === 'error' ? 'foreground' : 'background',
    duration: toastDuration(input),
    data: { actions, open: input.open },
  })
}

/** Closes a toast shown elsewhere, as a Reminder acted on in another tab. */
export const dismissToast = (id: string) => toastManager.close(id)

/** A write that failed and can be tried again: "Couldn't save _Call mom_ · Retry", until acted on. */
export const notifyFailedWrite = (what: string, retry: () => void, text?: string) =>
  notify({ type: 'error', title: `Couldn’t ${what}`, text, action: { label: 'Retry', run: retry }, sticky: true })

/** A Reminder firing while the app is open: "Reminder · _Call mom_ · Open · Done", until acted on. */
export const notifyReminder = (reminder: { id: string; title: string; open: () => void; done: () => void }) =>
  notify({
    id: `reminder:${reminder.id}`,
    title: 'Reminder',
    text: reminder.title,
    open: reminder.open,
    actions: [
      { label: 'Open', run: reminder.open },
      { label: 'Done', run: reminder.done },
    ],
    sticky: true,
  })

/** A new version of Karine is out. Only the User reloads: the app never reloads on its own. */
export const notifyAppUpdated = () =>
  notify({
    id: 'app-updated',
    title: 'Karine has updated',
    action: { label: 'Reload', run: () => window.location.reload() },
    sticky: true,
  })
