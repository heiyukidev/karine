import type { Id } from '@convex/dataModel'

export type ContactStatus = 'pending' | 'accepted' | 'refused'

export type ShareUpdateChannel = 'push' | 'email' | 'both'

export interface OutboundContact {
  _id: Id<'contacts'>
  inviterUserId: string
  inviteeEmail: string
  inviteeUserId?: string
  status: ContactStatus
  refusedAt?: number
  cooldownEndsAt?: number
  createdAt: number
  acceptedAt?: number
}

export interface InboundPendingContact {
  _id: Id<'contacts'>
  inviterUserId: string
  inviterDisplayName: string
  status: ContactStatus
  createdAt: number
}

export interface InvitePreview {
  contactId: Id<'contacts'>
  inviterDisplayName: string
  inviteeEmailNormalized: string
  status: ContactStatus
}
