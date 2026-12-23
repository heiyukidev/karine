import { isEmpty, map, trim } from 'lodash'
import { v } from 'convex/values'
import type { Doc } from './_generated/dataModel'
import type { QueryCtx } from './_generated/server'
import { mutation, query } from './_generated/server'
import { resolveUser } from './lib/auth'
import { hashInviteToken, normalizeContactEmail } from './lib/contactTokens'
import {
  acceptInviteForUser,
  cancelInviteForUser,
  findContactByTokenHash,
  inviteContactForUser,
  inviterDisplayNameForUser,
  refuseInviteForUser,
  removeContactForUser,
  resendInviteForUser,
} from './lib/contactWrite'
import { getDocById } from './lib/getDocById'

type ContactDoc = Doc<'contacts'>

export const listOutboundForUser = async (ctx: QueryCtx, userId: string): Promise<ContactDoc[]> => {
  const contacts = await ctx.db
    .query('contacts')
    .withIndex('by_inviterUserId_inviteeEmailNormalized', (q) => q.eq('inviterUserId', userId))
    .collect()
  return contacts
}

export const listInboundPendingForUser = async (ctx: QueryCtx, user: Doc<'users'>): Promise<ContactDoc[]> => {
  const userId = user._id as string
  const userEmailNormalized = normalizeContactEmail(user.email)

  const byUserId = await ctx.db
    .query('contacts')
    .withIndex('by_inviteeUserId', (q) => q.eq('inviteeUserId', userId))
    .collect()

  const byEmail = await ctx.db
    .query('contacts')
    .withIndex('by_inviteeEmailNormalized', (q) => q.eq('inviteeEmailNormalized', userEmailNormalized))
    .collect()

  const merged = [...byUserId, ...byEmail]
  const seen = new Set<string>()
  const pending: ContactDoc[] = []

  for (const contact of merged) {
    if (contact.status !== 'pending') continue
    const key = contact._id as string
    if (seen.has(key)) continue
    seen.add(key)
    pending.push(contact)
  }

  return pending
}

const serializeOutboundContact = (contact: ContactDoc) => ({
  _id: contact._id,
  inviterUserId: contact.inviterUserId,
  inviteeEmail: contact.inviteeEmail,
  inviteeUserId: contact.inviteeUserId,
  status: contact.status,
  refusedAt: contact.refusedAt,
  cooldownEndsAt: contact.cooldownEndsAt,
  createdAt: contact.createdAt,
  acceptedAt: contact.acceptedAt,
})

export const inviteByEmail = mutation({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await inviteContactForUser(ctx, { userId: user._id as string, email: args.email })
  },
})

export const resendInvite = mutation({
  args: { contactId: v.id('contacts') },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    await resendInviteForUser(ctx, { userId: user._id as string, contactId: args.contactId })
  },
})

export const cancelInvite = mutation({
  args: { contactId: v.id('contacts') },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    await cancelInviteForUser(ctx, { userId: user._id as string, contactId: args.contactId })
  },
})

export const acceptInvite = mutation({
  args: {
    contactId: v.optional(v.id('contacts')),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await acceptInviteForUser(ctx, {
      userId: user._id as string,
      contactId: args.contactId,
      token: args.token,
    })
  },
})

export const refuseInvite = mutation({
  args: {
    contactId: v.optional(v.id('contacts')),
    token: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    await refuseInviteForUser(ctx, {
      userId: user._id as string,
      contactId: args.contactId,
      token: args.token,
    })
  },
})

export const removeContact = mutation({
  args: { contactId: v.id('contacts') },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    await removeContactForUser(ctx, { userId: user._id as string, contactId: args.contactId })
  },
})

export const listOutbound = query({
  args: {},
  handler: async (ctx) => {
    const user = await resolveUser(ctx)
    const contacts = await listOutboundForUser(ctx, user._id as string)
    return map(contacts, (contact) => serializeOutboundContact(contact))
  },
})

/** Pending stays actionable. Refused stays on the link so the recipient sees that they declined. */
export const invitePreviewForContact = (contact: ContactDoc | null, inviter: Doc<'users'> | null) => {
  if (!contact || !inviter) return null
  if (contact.status !== 'pending' && contact.status !== 'refused') return null
  return {
    contactId: contact._id,
    inviterDisplayName: inviterDisplayNameForUser(inviter),
    inviteeEmailNormalized: contact.inviteeEmailNormalized,
    status: contact.status,
  }
}

export const inboundPendingRowForContact = async (ctx: QueryCtx, contact: ContactDoc) => {
  const inviter = await getDocById(ctx, 'users', contact.inviterUserId)
  return {
    _id: contact._id,
    inviterUserId: contact.inviterUserId,
    inviterDisplayName: inviter ? inviterDisplayNameForUser(inviter) : 'Unknown',
    status: contact.status,
    createdAt: contact.createdAt,
  }
}

export const listInboundPending = query({
  args: {},
  handler: async (ctx) => {
    const user = await resolveUser(ctx)
    const contacts = await listInboundPendingForUser(ctx, user)
    return Promise.all(map(contacts, (contact) => inboundPendingRowForContact(ctx, contact)))
  },
})

export const getInvitePreviewByToken = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const token = trim(args.token)
    if (isEmpty(token)) return null

    const hash = await hashInviteToken(token)
    const contact = await findContactByTokenHash(ctx, hash)
    const inviter = contact ? await getDocById(ctx, 'users', contact.inviterUserId) : null
    return invitePreviewForContact(contact, inviter)
  },
})
