import { ConvexError } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

/**
 * Shared guard for Task shares and Contact List shares (ADR-0012): both
 * require an accepted Contact owned by the sharer whose invitee has joined.
 */
export const assertAcceptedContactForShare = async (
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  ownerUserId: string,
): Promise<Doc<'contacts'>> => {
  const contact = await ctx.db.get(contactId)
  if (!contact) throw new ConvexError('That contact is no longer here.')
  if (contact.inviterUserId !== ownerUserId) throw new ConvexError("You can't share with this contact.")
  if (contact.status !== 'accepted') throw new ConvexError("This contact hasn't accepted your invite yet.")
  if (!contact.inviteeUserId) throw new ConvexError("This contact hasn't joined yet.")
  return contact
}
