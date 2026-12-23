import { assign, filter, isEmpty, map, trim } from 'lodash'
import { runWrite, shareWriteErrorMessage, SKIP } from './shareChromeCore'

export const contactActionErrorMessage = shareWriteErrorMessage

export type ShareUpdateChannel = 'push' | 'email' | 'both'

export type ShareUpdateChannelOption = {
  value: ShareUpdateChannel
  label: 'Push' | 'Email' | 'Both'
}

const SHARE_UPDATE_CHANNEL_OPTIONS: ShareUpdateChannelOption[] = [
  { value: 'push', label: 'Push' },
  { value: 'email', label: 'Email' },
  { value: 'both', label: 'Both' },
]

export type ContactsChromeWrite = { kind: 'skip' } | { kind: 'done' }

export type ContactsConfirmButton = {
  text: string
  style?: 'cancel' | 'default' | 'destructive'
  role: 'cancel' | 'confirm'
}

export type ContactsConfirm = {
  title: string
  body: string
  buttons: ContactsConfirmButton[]
}

export type ContactsPresent = {
  alert: (title: string, message: string) => void
  confirm: (confirm: ContactsConfirm) => Promise<boolean>
  toast: (message: string) => void
}

export type ContactsChromePorts<ContactId extends string = string> = {
  inviteByEmail: (args: { email: string }) => Promise<unknown>
  resendInvite: (args: { contactId: ContactId }) => Promise<unknown>
  cancelInvite: (args: { contactId: ContactId }) => Promise<unknown>
  acceptInvite: (args: { contactId: ContactId }) => Promise<unknown>
  refuseInvite: (args: { contactId: ContactId }) => Promise<unknown>
  removeContact: (args: { contactId: ContactId }) => Promise<unknown>
  updateShareChannel: (args: { channel: ShareUpdateChannel }) => Promise<unknown>
}

export type ContactsChrome<ContactId extends string = string> = {
  invite: (email: string) => Promise<ContactsChromeWrite>
  accept: (contactId: ContactId) => Promise<ContactsChromeWrite>
  refuse: (contactId: ContactId) => Promise<ContactsChromeWrite>
  resend: (contactId: ContactId) => Promise<ContactsChromeWrite>
  cancel: (contactId: ContactId) => Promise<ContactsChromeWrite>
  remove: (contactId: ContactId, label: string) => Promise<ContactsChromeWrite>
  setChannel: (channel: ShareUpdateChannel) => Promise<ContactsChromeWrite>
}

const MS_PER_DAY = 1000 * 60 * 60 * 24

const removeConfirm = (label: string): ContactsConfirm => ({
  title: 'Remove contact',
  body: `Remove ${label} from your contacts?`,
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Remove', style: 'destructive', role: 'confirm' },
  ],
})

export type ContactsChromeContact = {
  status: string
  cooldownEndsAt?: number
}

export type ContactsChromeRow<T extends ContactsChromeContact> = T & { cooldownLabel: string }

export type ContactsChromeView<T extends ContactsChromeContact = ContactsChromeContact> = {
  accepted: T[]
  outboundPending: ContactsChromeRow<T>[]
  refused: ContactsChromeRow<T>[]
  channelOptions: ShareUpdateChannelOption[]
}

const formatContactCooldown = (endsAt: number | undefined, now: number): string => {
  if (!endsAt) return ''
  const daysLeft = Math.ceil((endsAt - now) / MS_PER_DAY)
  if (daysLeft <= 0) return 'You can invite again'
  return `You can invite again in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`
}

const partitionOutboundContacts = <T extends ContactsChromeContact>(
  contacts: T[],
): { accepted: T[]; outboundPending: T[]; refused: T[] } => ({
  accepted: filter<T>(contacts, (contact) => contact.status === 'accepted'),
  outboundPending: filter<T>(contacts, (contact) => contact.status === 'pending'),
  refused: filter<T>(contacts, (contact) => contact.status === 'refused'),
})

const withCooldownLabel = <T extends ContactsChromeContact>(contact: T, now: number): ContactsChromeRow<T> =>
  assign({}, contact, { cooldownLabel: formatContactCooldown(contact.cooldownEndsAt, now) })

export const resolveContactsChromeView = <T extends ContactsChromeContact>({
  contacts,
  now = Date.now(),
}: {
  contacts: T[]
  now?: number
}): ContactsChromeView<T> => {
  const { accepted, outboundPending, refused } = partitionOutboundContacts(contacts)
  return {
    accepted,
    outboundPending: map(outboundPending, (contact) => withCooldownLabel(contact, now)),
    refused: map(refused, (contact) => withCooldownLabel(contact, now)),
    channelOptions: SHARE_UPDATE_CHANNEL_OPTIONS,
  }
}

export const createContactsChrome = <ContactId extends string = string>({
  ports,
  present,
}: {
  ports: ContactsChromePorts<ContactId>
  present: ContactsPresent
}): ContactsChrome<ContactId> => ({
  invite: async (email) => {
    const trimmed = trim(email)
    if (isEmpty(trimmed)) {
      present.alert('Email required', 'Enter an email address to invite someone.')
      return SKIP
    }
    return runWrite(
      () => ports.inviteByEmail({ email: trimmed }),
      () => present.toast('Invite sent'),
      'Invite failed',
      'Unable to send invite.',
      present,
    )
  },
  accept: (contactId) =>
    runWrite(
      () => ports.acceptInvite({ contactId }),
      () => present.toast('Invite accepted'),
      'Error',
      'Unable to accept invite.',
      present,
    ),
  refuse: (contactId) =>
    runWrite(
      () => ports.refuseInvite({ contactId }),
      () => present.toast('Invite declined'),
      'Error',
      'Unable to decline invite.',
      present,
    ),
  resend: (contactId) =>
    runWrite(
      () => ports.resendInvite({ contactId }),
      () => present.toast('Invite resent'),
      'Error',
      'Unable to resend.',
      present,
    ),
  cancel: (contactId) =>
    runWrite(
      () => ports.cancelInvite({ contactId }),
      () => present.toast('Invite cancelled'),
      'Error',
      'Unable to cancel.',
      present,
    ),
  remove: async (contactId, label) => {
    const confirmed = await present.confirm(removeConfirm(label))
    if (!confirmed) return SKIP
    return runWrite(
      () => ports.removeContact({ contactId }),
      () => present.toast('Contact removed'),
      'Error',
      'Unable to remove contact.',
      present,
    )
  },
  setChannel: (channel) =>
    runWrite(
      () => ports.updateShareChannel({ channel }),
      () => undefined,
      'Error',
      'Unable to update notification preference.',
      present,
    ),
})
