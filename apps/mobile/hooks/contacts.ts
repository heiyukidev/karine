import { useQuery, useMutation } from 'convex/react'
import { api } from '@convex/api'
import { useMemo } from 'react'
import { filter } from 'lodash'

export type ConvexContact = NonNullable<ReturnType<typeof useQuery<typeof api.contacts.listOutbound>>>[number]

export type ConvexInboundContact = NonNullable<
  ReturnType<typeof useQuery<typeof api.contacts.listInboundPending>>
>[number]

export const useContactsOutbound = () => {
  const data = useQuery(api.contacts.listOutbound, {})
  const contacts = useMemo(() => data ?? [], [data])
  return { contacts, isLoading: data === undefined }
}

export const useAcceptedContacts = () => {
  const { contacts, isLoading } = useContactsOutbound()
  const acceptedContacts = useMemo(() => filter(contacts, (c) => c.status === 'accepted'), [contacts])
  return { acceptedContacts, isLoading }
}

export const useContactsInboundPending = () => {
  const data = useQuery(api.contacts.listInboundPending, {})
  const pending = useMemo(() => data ?? [], [data])
  return { pending, isLoading: data === undefined }
}

export const useInviteContactByEmail = () => useMutation(api.contacts.inviteByEmail)

export const useResendContactInvite = () => useMutation(api.contacts.resendInvite)

export const useCancelContactInvite = () => useMutation(api.contacts.cancelInvite)

export const useAcceptContactInvite = () => useMutation(api.contacts.acceptInvite)

export const useRefuseContactInvite = () => useMutation(api.contacts.refuseInvite)

export const useRemoveContact = () => useMutation(api.contacts.removeContact)
