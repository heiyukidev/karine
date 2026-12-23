import { find, get, map, trim } from 'lodash'
import {
  createShareChrome,
  resolveAvailableContacts,
  resolveShareEmptyCopy,
  type ShareChrome,
  type ShareChromeConfirm,
  type ShareChromeConfirmButton,
  type ShareChromeContact,
  type ShareChromePresent,
  type ShareChromeUnshareTarget,
  type ShareChromeWrite,
} from './shareChromeCore'

export type {
  ShareChrome,
  ShareChromeConfirm,
  ShareChromeConfirmButton,
  ShareChromeContact,
  ShareChromePresent,
  ShareChromeUnshareTarget,
  ShareChromeWrite,
}

export type TaskShareChromeWrite = ShareChromeWrite
export type TaskShareConfirmButton = ShareChromeConfirmButton
export type TaskShareConfirm = ShareChromeConfirm
export type TaskSharePresent = ShareChromePresent
export type TaskShareUnshareTarget<ContactId extends string = string> = ShareChromeUnshareTarget<ContactId>
export type TaskShareChrome<ContactId extends string = string> = ShareChrome<ContactId>
export type TaskShareContact<ContactId extends string = string> = ShareChromeContact<ContactId>

export type ListShareChromeWrite = ShareChromeWrite
export type ListShareConfirmButton = ShareChromeConfirmButton
export type ListShareConfirm = ShareChromeConfirm
export type ListSharePresent = ShareChromePresent
export type ListShareUnshareTarget<ContactId extends string = string> = ShareChromeUnshareTarget<ContactId>
export type ListShareChrome<ContactId extends string = string> = ShareChrome<ContactId>
export type ListShareContact<ContactId extends string = string> = ShareChromeContact<ContactId>

export type TaskShareChromePorts<ContactId extends string = string> = {
  shareToContact: (args: { taskId: string; contactId: ContactId }) => Promise<unknown>
  unshareFromContact: (args: { taskId: string; contactId: ContactId }) => Promise<unknown>
  unshareFromUser: (args: { taskId: string; userId: string }) => Promise<unknown>
  setTaskPublicLink: (args: { taskId: string; isPublic: boolean }) => Promise<{ publicUrl: string | null }>
}

export type ListShareChromePorts<ContactId extends string = string> = {
  shareListToContact: (args: { teamId: string; contactId: ContactId }) => Promise<unknown>
  unshareListFromContact: (args: { teamId: string; contactId: ContactId }) => Promise<unknown>
  unshareListFromUser: (args: { teamId: string; userId: string }) => Promise<unknown>
  setListPublicLink: (args: { teamId: string; isPublic: boolean }) => Promise<{ publicUrl: string | null }>
}

export type TaskShareMembership = {
  _id: string
  userId: string
  myDoneAt?: number
}

export type ListShareGrant = {
  _id: string
  userId: string
}

export type SharedTaskContact<ContactId extends string = string> = {
  membershipId: string
  userId: string
  contactId?: ContactId
  label: string
  myDoneAt?: number
}

export type SharedListContact<ContactId extends string = string> = {
  grantId: string
  userId: string
  contactId?: ContactId
  label: string
}

export type TaskShareChromeView<
  T extends ShareChromeContact<string> = ShareChromeContact,
  ContactId extends string = string,
> = {
  sharedContacts: SharedTaskContact<ContactId>[]
  availableContacts: T[]
  emptyCopy: string
  publicLinkUrl: string | null
}

export type ListShareChromeView<
  T extends ShareChromeContact<string> = ShareChromeContact,
  ContactId extends string = string,
> = {
  sharedContacts: SharedListContact<ContactId>[]
  availableContacts: T[]
  emptyCopy: string
  publicLinkUrl: string | null
}

const acceptedContactForUser = <ContactId extends string>(contacts: ShareChromeContact<ContactId>[], userId: string) =>
  find(contacts, (row) => get(row, 'inviteeUserId') === userId && get(row, 'status') === 'accepted')

const sharedContactLabel = (contact: ShareChromeContact<string> | undefined): string =>
  get(contact, 'inviteeEmail') ?? 'Contact'

const resolvePublicTaskUrl = (
  localUrl: string | null | undefined,
  siteBaseUrl: string,
  token: string | null | undefined,
): string | null => {
  if (localUrl) return localUrl
  if (!token) return null
  return `${trim(siteBaseUrl).replace(/\/$/, '')}/p/${token}`
}

const resolvePublicListUrl = (
  localUrl: string | null | undefined,
  shareStateUrl: string | null | undefined,
): string | null => localUrl || shareStateUrl || null

const resolveSharedTaskContacts = <ContactId extends string>(
  memberships: TaskShareMembership[],
  contacts: ShareChromeContact<ContactId>[],
): SharedTaskContact<ContactId>[] =>
  map(memberships, (membership) => {
    const contact = acceptedContactForUser(contacts, membership.userId)
    return {
      membershipId: membership._id,
      userId: membership.userId,
      contactId: contact?._id,
      label: sharedContactLabel(contact),
      myDoneAt: membership.myDoneAt,
    }
  })

const resolveSharedListContacts = <ContactId extends string>(
  grants: ListShareGrant[],
  contacts: ShareChromeContact<ContactId>[],
): SharedListContact<ContactId>[] =>
  map(grants, (grant) => {
    const contact = acceptedContactForUser(contacts, grant.userId)
    return {
      grantId: grant._id,
      userId: grant.userId,
      contactId: contact?._id,
      label: sharedContactLabel(contact),
    }
  })

export const resolveTaskShareChromeView = <T extends ShareChromeContact<string>, ContactId extends string = string>({
  memberships,
  allContacts,
  acceptedContacts,
  localUrl,
  siteBaseUrl,
  token,
}: {
  memberships: TaskShareMembership[]
  allContacts: ShareChromeContact<ContactId>[]
  acceptedContacts: T[]
  localUrl: string | null | undefined
  siteBaseUrl: string
  token: string | null | undefined
}): TaskShareChromeView<T, ContactId> => ({
  sharedContacts: resolveSharedTaskContacts(memberships, allContacts),
  availableContacts: resolveAvailableContacts(acceptedContacts, map(memberships, 'userId')),
  emptyCopy: resolveShareEmptyCopy(acceptedContacts, 'task'),
  publicLinkUrl: resolvePublicTaskUrl(localUrl, siteBaseUrl, token),
})

export const resolveListShareChromeView = <T extends ShareChromeContact<string>, ContactId extends string = string>({
  grants,
  allContacts,
  acceptedContacts,
  localUrl,
  shareStateUrl,
}: {
  grants: ListShareGrant[]
  allContacts: ShareChromeContact<ContactId>[]
  acceptedContacts: T[]
  localUrl?: string | null
  shareStateUrl?: string | null
}): ListShareChromeView<T, ContactId> => ({
  sharedContacts: resolveSharedListContacts(grants, allContacts),
  availableContacts: resolveAvailableContacts(acceptedContacts, map(grants, 'userId')),
  emptyCopy: resolveShareEmptyCopy(acceptedContacts, 'list'),
  publicLinkUrl: resolvePublicListUrl(localUrl, shareStateUrl),
})

export const createTaskShareChrome = <ContactId extends string = string>({
  taskId,
  ports,
  present,
}: {
  taskId: string
  ports: TaskShareChromePorts<ContactId>
  present: ShareChromePresent
}): ShareChrome<ContactId> =>
  createShareChrome({
    bound: { taskId },
    ports: {
      shareToContact: ports.shareToContact,
      unshareFromContact: ports.unshareFromContact,
      unshareFromUser: ports.unshareFromUser,
      setPublicLink: ports.setTaskPublicLink,
    },
    present,
    noun: 'task',
  })

export const createListShareChrome = <ContactId extends string = string>({
  teamId,
  ports,
  present,
}: {
  teamId: string
  ports: ListShareChromePorts<ContactId>
  present: ShareChromePresent
}): ShareChrome<ContactId> =>
  createShareChrome({
    bound: { teamId },
    ports: {
      shareToContact: ports.shareListToContact,
      unshareFromContact: ports.unshareListFromContact,
      unshareFromUser: ports.unshareListFromUser,
      setPublicLink: ports.setListPublicLink,
    },
    present,
    noun: 'list',
  })
