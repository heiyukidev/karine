import { filter } from 'lodash'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { normalizeContactEmail } from './contactTokens'

export const attachInviteeUserIdForEmail = async (
  ctx: MutationCtx,
  userId: Id<'users'>,
  email: string,
): Promise<void> => {
  const inviteeEmailNormalized = normalizeContactEmail(email)
  const pendingByEmail = await ctx.db
    .query('contacts')
    .withIndex('by_inviteeEmailNormalized', (q) => q.eq('inviteeEmailNormalized', inviteeEmailNormalized))
    .collect()

  const toAttach = filter(
    pendingByEmail,
    (contact) => contact.status === 'pending' && contact.inviteeUserId !== (userId as string),
  )

  for (const contact of toAttach) {
    await ctx.db.patch(contact._id, { inviteeUserId: userId as string })
  }
}
