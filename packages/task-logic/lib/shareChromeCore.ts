// Internal seam of List-share chrome and Task-share chrome: present→mutate write, public-link copy/open, available-contact partition.
// Adapters and tests must not import.
import { assign, filter, get, includes, isEmpty, isPlainObject, isString, trim } from 'lodash'

export type ShareChromeWrite = { kind: 'skip' } | { kind: 'done' }

export type ShareChromeNoun = 'task' | 'list'

export type ShareChromeAlertPresent = {
  alert: (title: string, message: string) => void
}

export type ShareChromeLinkPresent = {
  clipboard: (url: string) => void
  toast: (message: string) => void
  openUrl: (url: string) => void
}

export type ShareChromeConfirmButton = {
  text: string
  style?: 'cancel' | 'default' | 'destructive'
  role: 'cancel' | 'confirm'
}

export type ShareChromeConfirm = {
  title: string
  body: string
  buttons: ShareChromeConfirmButton[]
}

export type ShareChromePresent = ShareChromeAlertPresent &
  ShareChromeLinkPresent & {
    confirm: (confirm: ShareChromeConfirm) => Promise<boolean>
  }

export type ShareChromeUnshareTarget<ContactId extends string = string> = {
  contactId?: ContactId
  userId: string
}

export type ShareChrome<ContactId extends string = string> = {
  share: (contactId: ContactId) => Promise<ShareChromeWrite>
  unshare: (target: ShareChromeUnshareTarget<ContactId>) => Promise<ShareChromeWrite>
  enablePublicLink: () => Promise<ShareChromeWrite>
  disablePublicLink: () => Promise<ShareChromeWrite>
  copyPublicLink: (url: string | null) => ShareChromeWrite
  openPublicLink: (url: string | null) => ShareChromeWrite
}

export type ShareChromeContact<ContactId extends string = string> = {
  _id: ContactId
  inviteeUserId?: string
  inviteeEmail?: string
  status?: string
}

export type ShareChromeBoundPorts<TBound extends Record<string, string>, ContactId extends string = string> = {
  shareToContact: (args: TBound & { contactId: ContactId }) => Promise<unknown>
  unshareFromContact: (args: TBound & { contactId: ContactId }) => Promise<unknown>
  unshareFromUser: (args: TBound & { userId: string }) => Promise<unknown>
  setPublicLink: (args: TBound & { isPublic: boolean }) => Promise<{ publicUrl: string | null }>
}

export const SKIP: ShareChromeWrite = { kind: 'skip' }
export const DONE: ShareChromeWrite = { kind: 'done' }

const UNCAUGHT_CONVEX_ERROR = /Uncaught ConvexError:\s*([^\n]+)/

/** The sentence a person should see. Convex puts it on `data` and redacts a plain Error to "Server Error". */
export const shareWriteErrorMessage = (err: unknown, fallback: string): string => {
  const data = get(err, 'data')
  if (isString(data) && trim(data) !== '') return trim(data)
  if (isPlainObject(data)) {
    const message = get(data, 'message')
    if (isString(message) && trim(message) !== '') return trim(message)
  }
  if (!(err instanceof Error)) return fallback
  const text = trim(err.message)
  if (text === '') return fallback
  const uncaught = UNCAUGHT_CONVEX_ERROR.exec(text)
  const uncaughtMessage = uncaught?.[1]
  if (uncaughtMessage !== undefined && trim(uncaughtMessage) !== '') return trim(uncaughtMessage)
  if (includes(text, '[CONVEX') && includes(text, 'Server Error')) return fallback
  return text
}

const shareChromeCopyFor = (noun: ShareChromeNoun) => ({
  sharedToast: noun === 'task' ? 'Task shared' : 'List shared',
  shareFailedTitle: 'Share failed',
  shareFailedFallback: `Unable to share ${noun}.`,
  unshareToast: 'Contact removed',
  unshareErrorTitle: 'Error',
  unshareFallback: 'Unable to unshare.',
  unshareConfirm: {
    title: 'Unshare',
    body: `Remove this contact from the shared ${noun}?`,
    buttons: [
      { text: 'Cancel', style: 'cancel', role: 'cancel' },
      { text: 'Unshare', style: 'destructive', role: 'confirm' },
    ],
  } satisfies ShareChromeConfirm,
  publicLinkEnabledToast: 'Public link enabled',
  publicLinkDisabledToast: 'Public link disabled',
  publicLinkErrorTitle: 'Error',
  publicLinkFallback: 'Unable to update public link.',
  disablePublicConfirm: {
    title: 'Disable public link?',
    body: `Anyone with the current link will no longer be able to view this ${noun}.`,
    buttons: [
      { text: 'Cancel', style: 'cancel', role: 'cancel' },
      { text: 'Disable', style: 'destructive', role: 'confirm' },
    ],
  } satisfies ShareChromeConfirm,
})

export const runWrite = async (
  write: () => Promise<unknown>,
  onSuccess: () => void,
  alertTitle: string,
  fallback: string,
  present: ShareChromeAlertPresent,
): Promise<ShareChromeWrite> => {
  try {
    await write()
    onSuccess()
    return DONE
  } catch (err) {
    present.alert(alertTitle, shareWriteErrorMessage(err, fallback))
    return SKIP
  }
}

export const copyPublicLink = (url: string | null, present: ShareChromeLinkPresent): ShareChromeWrite => {
  if (!url) return SKIP
  present.clipboard(url)
  present.toast('Link copied')
  return DONE
}

export const openPublicLink = (url: string | null, present: ShareChromeLinkPresent): ShareChromeWrite => {
  if (!url) return SKIP
  present.openUrl(url)
  return DONE
}

export const resolveAvailableContacts = <T extends Pick<ShareChromeContact, 'inviteeUserId'>>(
  acceptedContacts: T[],
  sharedUserIds: string[],
): T[] =>
  filter(acceptedContacts, (contact) => {
    const inviteeUserId = get(contact, 'inviteeUserId')
    if (!inviteeUserId) return false
    return !includes(sharedUserIds, inviteeUserId)
  })

export const resolveShareEmptyCopy = (acceptedContacts: unknown[], noun: ShareChromeNoun): string =>
  isEmpty(acceptedContacts) ? `Add contacts in Settings to share ${noun}s.` : 'All contacts already have access.'

export const createShareChrome = <TBound extends Record<string, string>, ContactId extends string = string>({
  bound,
  ports,
  present,
  noun,
}: {
  bound: TBound
  ports: ShareChromeBoundPorts<TBound, ContactId>
  present: ShareChromePresent
  noun: ShareChromeNoun
}): ShareChrome<ContactId> => {
  const copy = shareChromeCopyFor(noun)
  return {
    share: (contactId) =>
      runWrite(
        () => ports.shareToContact(assign({}, bound, { contactId })),
        () => present.toast(copy.sharedToast),
        copy.shareFailedTitle,
        copy.shareFailedFallback,
        present,
      ),
    unshare: async (target) => {
      const confirmed = await present.confirm(copy.unshareConfirm)
      if (!confirmed) return SKIP
      return runWrite(
        () =>
          target.contactId
            ? ports.unshareFromContact(assign({}, bound, { contactId: target.contactId }))
            : ports.unshareFromUser(assign({}, bound, { userId: target.userId })),
        () => present.toast(copy.unshareToast),
        copy.unshareErrorTitle,
        copy.unshareFallback,
        present,
      )
    },
    enablePublicLink: () =>
      runWrite(
        () => ports.setPublicLink(assign({}, bound, { isPublic: true })),
        () => present.toast(copy.publicLinkEnabledToast),
        copy.publicLinkErrorTitle,
        copy.publicLinkFallback,
        present,
      ),
    disablePublicLink: async () => {
      const confirmed = await present.confirm(copy.disablePublicConfirm)
      if (!confirmed) return SKIP
      return runWrite(
        () => ports.setPublicLink(assign({}, bound, { isPublic: false })),
        () => present.toast(copy.publicLinkDisabledToast),
        copy.publicLinkErrorTitle,
        copy.publicLinkFallback,
        present,
      )
    },
    copyPublicLink: (url) => copyPublicLink(url, present),
    openPublicLink: (url) => openPublicLink(url, present),
  }
}
