import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useAuth } from '@clerk/vue'
import { useConvexMutation } from 'convex-vue'
import { filter } from 'lodash'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import type { InboundPendingContact, InvitePreview, OutboundContact } from '@/types/Contact'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'

export const useOutboundContacts = () => {
  const { isSignedIn } = useAuth()

  const { data, isPending } = useReactiveConvexQuery(
    api.contacts.listOutbound,
    {},
    {
      enabled: computed(() => !!isSignedIn.value),
      transform: (result): OutboundContact[] => result,
    },
  )

  const contacts = computed(() => data.value ?? [])
  const acceptedContacts = computed(() => filter(contacts.value, (contact) => contact.status === 'accepted'))
  const pendingOutbound = computed(() => filter(contacts.value, (contact) => contact.status === 'pending'))
  const refusedContacts = computed(() => filter(contacts.value, (contact) => contact.status === 'refused'))

  return { contacts, acceptedContacts, pendingOutbound, refusedContacts, isPending }
}

export const useInboundPendingContacts = () => {
  const { isSignedIn } = useAuth()

  const { data, isPending } = useReactiveConvexQuery(
    api.contacts.listInboundPending,
    {},
    {
      enabled: computed(() => !!isSignedIn.value),
      transform: (result): InboundPendingContact[] => result,
    },
  )

  return {
    inboundPending: computed(() => data.value ?? []),
    isPending,
  }
}

export const useInvitePreviewByToken = (token: MaybeRefOrGetter<string | undefined>) => {
  const { isSignedIn } = useAuth()

  const queryArgs = computed(() => {
    const value = toValue(token)
    return value ? { token: value } : 'skip'
  })

  const { data, isPending } = useReactiveConvexQuery(api.contacts.getInvitePreviewByToken, queryArgs, {
    enabled: computed(() => isSignedIn.value === true),
    transform: (result): InvitePreview | null => result,
  })

  return {
    preview: computed(() => data.value ?? null),
    isPending,
  }
}

export const useInviteContactByEmail = () => {
  const { mutate } = useConvexMutation(api.contacts.inviteByEmail)
  return async (email: string) => mutate({ email })
}

export const useResendContactInvite = () => {
  const { mutate } = useConvexMutation(api.contacts.resendInvite)
  return async (contactId: Id<'contacts'>) => mutate({ contactId })
}

export const useCancelContactInvite = () => {
  const { mutate } = useConvexMutation(api.contacts.cancelInvite)
  return async (contactId: Id<'contacts'>) => mutate({ contactId })
}

export const useAcceptContactInvite = () => {
  const { mutate } = useConvexMutation(api.contacts.acceptInvite)
  return async (args: { contactId?: Id<'contacts'>; token?: string }) => mutate(args)
}

export const useRefuseContactInvite = () => {
  const { mutate } = useConvexMutation(api.contacts.refuseInvite)
  return async (args: { contactId?: Id<'contacts'>; token?: string }) => mutate(args)
}

export const useRemoveContact = () => {
  const { mutate } = useConvexMutation(api.contacts.removeContact)
  return async (contactId: Id<'contacts'>) => mutate({ contactId })
}
