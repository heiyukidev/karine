// Web present ports for share + contacts chrome in @karine/task-logic:
// alert/toast via notify, confirm via the shared confirm dialog, clipboard/openUrl via browser APIs.
import { notify } from '@/lib/toast'
import type { ContactsPresent } from '@karine/task-logic/contacts-chrome'
import type { ListSharePresent, TaskSharePresent } from '@karine/task-logic/share-chrome'
import { presentConfirmWithButtons } from '@/composables/useConfirmDialog'

export const webSharePresent: TaskSharePresent & ListSharePresent & ContactsPresent = {
  alert: (title, message) => notify({ title, text: message, type: 'error' }),
  confirm: presentConfirmWithButtons,
  toast: (message) => notify({ title: message, type: 'success' }),
  clipboard: (url) => {
    void navigator.clipboard.writeText(url)
  },
  openUrl: (url) => {
    window.open(url, '_blank', 'noopener')
  },
}
