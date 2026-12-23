import { ConvexError } from 'convex/values'
import { filter, get, isEmpty, trim } from 'lodash'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { internal } from '../_generated/api'
import {
  CONTACT_REFUSE_COOLDOWN_MS,
  formatInviterDisplayName,
  generateInviteToken,
  hashInviteToken,
  normalizeContactEmail,
} from './contactTokens'
import { assertContactInviteRateLimit } from './contactInviteRateLimit'
import { revokeListShareGrantsForInviteeFromInviter } from './listSharing'
import { scheduleDomainEvent } from './productAnalytics'
import { getDocById } from './getDocById'

type ContactDoc = Doc<'contacts'>

export const inviterDisplayNameForUser = (user: Doc<'users'>): string =>
  formatInviterDisplayName({
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
  })

export const findContactByTokenHash = async (
  ctx: QueryCtx | MutationCtx,
  tokenHash: string,
): Promise<ContactDoc | null> => {
  return await ctx.db
    .query('contacts')
    .withIndex('by_inviteTokenHash', (q) => q.eq('inviteTokenHash', tokenHash))
    .unique()
}

const loadActorUser = async (ctx: MutationCtx, userId: string): Promise<Doc<'users'>> => {
  let user: Doc<'users'> | null = null
  try {
    user = await getDocById(ctx, 'users', userId)
  } catch {
    user = null
  }
  if (!user) throw new ConvexError('User not found')
  return user
}

const findContactByInviterAndEmail = async (
  ctx: QueryCtx | MutationCtx,
  inviterUserId: string,
  inviteeEmailNormalized: string,
): Promise<ContactDoc | null> => {
  return await ctx.db
    .query('contacts')
    .withIndex('by_inviterUserId_inviteeEmailNormalized', (q) =>
      q.eq('inviterUserId', inviterUserId).eq('inviteeEmailNormalized', inviteeEmailNormalized),
    )
    .unique()
}

const REINVITE_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
// Users carry no timezone. Name the first calendar day that is past the cooldown in every
// timezone, up to UTC+14, so the day we name is never one when the invite still fails.
const LATEST_UTC_OFFSET_MS = 14 * HOUR_MS

const reinviteBlockedMessage = (cooldownEndsAt: number): string => {
  const when = new Date(cooldownEndsAt + LATEST_UTC_OFFSET_MS + DAY_MS - 1)
  const day = when.getUTCDate()
  const month = get(REINVITE_MONTHS, when.getUTCMonth(), 'Jan')
  const year = when.getUTCFullYear()
  return `You can invite them again from ${day} ${month} ${year}.`
}

const assertInviteeEmailMatchesUser = (contact: ContactDoc, user: Doc<'users'>): void => {
  const userEmail = normalizeContactEmail(user.email)
  if (userEmail !== contact.inviteeEmailNormalized) {
    throw new ConvexError('Sign in with the email this invite was sent to.')
  }
}

const scheduleInviteEmail = async (
  ctx: MutationCtx,
  args: { toEmail: string; inviterDisplayName: string; inviteToken: string },
): Promise<void> => {
  await ctx.scheduler.runAfter(0, internal.contactInviteEmail.sendContactInviteEmail, {
    toEmail: args.toEmail,
    inviterDisplayName: args.inviterDisplayName,
    inviteToken: args.inviteToken,
  })
}

const mintInviteToken = async (): Promise<{ token: string; hash: string }> => {
  const token = generateInviteToken()
  const hash = await hashInviteToken(token)
  return { token, hash }
}

const lookupUserByNormalizedEmail = async (
  ctx: QueryCtx | MutationCtx,
  inviteeEmailNormalized: string,
): Promise<Doc<'users'> | null> => {
  return await ctx.db
    .query('users')
    .withIndex('by_emailNormalized', (q) => q.eq('emailNormalized', inviteeEmailNormalized))
    .unique()
}

const resendPendingInvite = async (
  ctx: MutationCtx,
  contact: ContactDoc,
  args: { rawEmail: string; inviterDisplayName: string; inviteeUserId?: string; inviterUserId: string },
): Promise<{ contactId: Id<'contacts'>; resent: boolean }> => {
  await assertContactInviteRateLimit(ctx, args.inviterUserId)

  const { token, hash } = await mintInviteToken()
  await ctx.db.patch(contact._id, {
    inviteTokenHash: hash,
    inviteeEmail: args.rawEmail,
    inviteeUserId: args.inviteeUserId ?? contact.inviteeUserId,
  })
  await scheduleInviteEmail(ctx, {
    toEmail: args.rawEmail,
    inviterDisplayName: args.inviterDisplayName,
    inviteToken: token,
  })
  await scheduleDomainEvent(ctx, {
    distinctId: args.inviterUserId,
    event: 'contact_invite_resent',
    properties: { contact_id: contact._id as string },
  })
  return { contactId: contact._id, resent: true }
}

export const inviteContactForUser = async (
  ctx: MutationCtx,
  args: { userId: string; email: string },
): Promise<{ contactId: Id<'contacts'>; resent: boolean }> => {
  const user = await loadActorUser(ctx, args.userId)

  const rawEmail = trim(args.email)
  if (isEmpty(rawEmail)) {
    throw new ConvexError('Enter an email address.')
  }

  const inviteeEmailNormalized = normalizeContactEmail(rawEmail)
  const inviterUserId = user._id as string

  if (inviteeEmailNormalized === normalizeContactEmail(user.email)) {
    throw new ConvexError('Cannot invite yourself')
  }

  const existing = await findContactByInviterAndEmail(ctx, inviterUserId, inviteeEmailNormalized)
  const inviteeUser = await lookupUserByNormalizedEmail(ctx, inviteeEmailNormalized)
  const inviteeUserId = inviteeUser ? (inviteeUser._id as string) : undefined
  const inviterDisplayName = inviterDisplayNameForUser(user)
  const now = Date.now()

  if (existing?.status === 'accepted') {
    return { contactId: existing._id, resent: false }
  }

  if (existing?.status === 'pending') {
    return await resendPendingInvite(ctx, existing, {
      rawEmail,
      inviterDisplayName,
      inviteeUserId,
      inviterUserId,
    })
  }

  if (existing?.status === 'refused') {
    if (existing.cooldownEndsAt !== undefined && existing.cooldownEndsAt > now) {
      throw new ConvexError(reinviteBlockedMessage(existing.cooldownEndsAt))
    }

    await assertContactInviteRateLimit(ctx, inviterUserId)

    const { token, hash } = await mintInviteToken()
    await ctx.db.patch(existing._id, {
      status: 'pending',
      inviteTokenHash: hash,
      inviteeEmail: rawEmail,
      inviteeUserId,
      refusedAt: undefined,
      cooldownEndsAt: undefined,
      acceptedAt: undefined,
      createdAt: now,
    })
    await scheduleInviteEmail(ctx, {
      toEmail: rawEmail,
      inviterDisplayName,
      inviteToken: token,
    })
    await scheduleDomainEvent(ctx, {
      distinctId: inviterUserId,
      event: 'contact_invite_sent',
      properties: { contact_id: existing._id as string },
    })
    return { contactId: existing._id, resent: false }
  }

  const raceExisting = await findContactByInviterAndEmail(ctx, inviterUserId, inviteeEmailNormalized)
  if (raceExisting?.status === 'pending') {
    return await resendPendingInvite(ctx, raceExisting, {
      rawEmail,
      inviterDisplayName,
      inviteeUserId,
      inviterUserId,
    })
  }
  if (raceExisting?.status === 'accepted') {
    return { contactId: raceExisting._id, resent: false }
  }

  await assertContactInviteRateLimit(ctx, inviterUserId)

  const { token, hash } = await mintInviteToken()
  const contactId = await ctx.db.insert('contacts', {
    inviterUserId,
    inviteeEmail: rawEmail,
    inviteeEmailNormalized,
    inviteeUserId,
    status: 'pending',
    inviteTokenHash: hash,
    createdAt: now,
  })

  await scheduleInviteEmail(ctx, {
    toEmail: rawEmail,
    inviterDisplayName,
    inviteToken: token,
  })
  await scheduleDomainEvent(ctx, {
    distinctId: inviterUserId,
    event: 'contact_invite_sent',
    properties: { contact_id: contactId as string },
  })

  return { contactId, resent: false }
}

export const resendInviteForUser = async (
  ctx: MutationCtx,
  args: { userId: string; contactId: Id<'contacts'> },
): Promise<void> => {
  const user = await loadActorUser(ctx, args.userId)

  const contact = await ctx.db.get(args.contactId)
  if (!contact) throw new ConvexError('That contact is no longer here.')
  if (contact.inviterUserId !== (user._id as string)) throw new ConvexError("You can't change this invite.")
  if (contact.status !== 'pending') throw new ConvexError('Only a pending invite can be resent.')

  await assertContactInviteRateLimit(ctx, user._id as string)

  const { token, hash } = await mintInviteToken()
  await ctx.db.patch(contact._id, { inviteTokenHash: hash })

  await scheduleInviteEmail(ctx, {
    toEmail: contact.inviteeEmail,
    inviterDisplayName: inviterDisplayNameForUser(user),
    inviteToken: token,
  })
  await scheduleDomainEvent(ctx, {
    distinctId: user._id as string,
    event: 'contact_invite_resent',
    properties: { contact_id: contact._id as string },
  })
}

export const cancelInviteForUser = async (
  ctx: MutationCtx,
  args: { userId: string; contactId: Id<'contacts'> },
): Promise<void> => {
  const contact = await ctx.db.get(args.contactId)
  if (!contact) throw new ConvexError('That contact is no longer here.')
  if (contact.inviterUserId !== args.userId) throw new ConvexError("You can't change this invite.")
  if (contact.status !== 'pending') throw new ConvexError('Only a pending invite can be cancelled.')

  await ctx.db.delete(contact._id)
  await scheduleDomainEvent(ctx, {
    distinctId: args.userId,
    event: 'contact_invite_cancelled',
    properties: { contact_id: contact._id as string },
  })
}

const resolveContactForInviteeAction = async (
  ctx: MutationCtx,
  args: { contactId?: Id<'contacts'>; token?: string },
): Promise<ContactDoc> => {
  if (args.token !== undefined && trim(args.token) !== '') {
    const hash = await hashInviteToken(trim(args.token))
    const byToken = await findContactByTokenHash(ctx, hash)
    if (!byToken) throw new ConvexError('That invite link is no longer valid.')
    return byToken
  }

  if (args.contactId !== undefined) {
    const contact = await ctx.db.get(args.contactId)
    if (!contact) throw new ConvexError('That contact is no longer here.')
    return contact
  }

  throw new Error('contactId or token is required')
}

export const acceptInviteForUser = async (
  ctx: MutationCtx,
  args: { userId: string; contactId?: Id<'contacts'>; token?: string },
): Promise<Id<'contacts'>> => {
  const user = await loadActorUser(ctx, args.userId)

  const contact = await resolveContactForInviteeAction(ctx, args)
  if (contact.status !== 'pending') {
    if (contact.status === 'accepted' && contact.inviteeUserId === (user._id as string)) {
      return contact._id
    }
    throw new ConvexError('This invite is no longer waiting for a response.')
  }

  assertInviteeEmailMatchesUser(contact, user)

  const now = Date.now()
  await ctx.db.patch(contact._id, {
    status: 'accepted',
    inviteeUserId: user._id as string,
    acceptedAt: now,
  })

  await scheduleDomainEvent(ctx, {
    distinctId: user._id as string,
    event: 'contact_invite_accepted',
    properties: { contact_id: contact._id as string },
  })

  return contact._id
}

export const refuseInviteForUser = async (
  ctx: MutationCtx,
  args: { userId: string; contactId?: Id<'contacts'>; token?: string },
): Promise<void> => {
  const user = await loadActorUser(ctx, args.userId)

  const contact = await resolveContactForInviteeAction(ctx, args)
  if (contact.status !== 'pending') {
    throw new ConvexError('This invite is no longer waiting for a response.')
  }

  assertInviteeEmailMatchesUser(contact, user)

  const now = Date.now()
  await ctx.db.patch(contact._id, {
    status: 'refused',
    inviteeUserId: user._id as string,
    refusedAt: now,
    cooldownEndsAt: now + CONTACT_REFUSE_COOLDOWN_MS,
  })

  await scheduleDomainEvent(ctx, {
    distinctId: user._id as string,
    event: 'contact_invite_refused',
    properties: { contact_id: contact._id as string },
  })

  await ctx.scheduler.runAfter(0, internal.notifications.sendNotificationToUser, {
    userId: contact.inviterUserId as Id<'users'>,
    title: 'Contact invite declined',
    body: 'Someone declined your contact invite.',
  })
}

export const removeContactForUser = async (
  ctx: MutationCtx,
  args: { userId: string; contactId: Id<'contacts'> },
): Promise<void> => {
  const contact = await ctx.db.get(args.contactId)
  if (!contact) throw new ConvexError('That contact is no longer here.')
  if (contact.inviterUserId !== args.userId) throw new ConvexError("You can't change this invite.")
  if (contact.status !== 'accepted') throw new ConvexError('Only accepted contacts can be removed')

  const inviteeUserId = contact.inviteeUserId
  if (inviteeUserId !== undefined) {
    const memberships = await ctx.db
      .query('taskMemberships')
      .withIndex('by_userId', (q) => q.eq('userId', inviteeUserId))
      .collect()

    const toDelete = filter(memberships, (membership) => membership.grantedByUserId === args.userId)
    for (const membership of toDelete) {
      await ctx.db.delete(membership._id)
    }

    await revokeListShareGrantsForInviteeFromInviter(ctx, args.userId, inviteeUserId)
  }

  await ctx.db.delete(contact._id)
  await scheduleDomainEvent(ctx, {
    distinctId: args.userId,
    event: 'contact_removed',
    properties: { contact_id: contact._id as string },
  })
}
