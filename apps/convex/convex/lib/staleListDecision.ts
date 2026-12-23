import { includes } from 'lodash'
import { STALE_LIST_DECISION, type StaleListDecision } from '@karine/types/catch-up'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { archiveTeamForUser, renameTeamForUser } from './teamWrite'

export type StaleListDecisionResult = { ok: true; decision: StaleListDecision; listId: string }

const OWNER_REFUSAL: Partial<Record<StaleListDecision, string>> = {
  [STALE_LIST_DECISION.archive]: 'Only the List owner can archive this List',
  [STALE_LIST_DECISION.markCollection]: 'Only the List owner can mark this List as a Collection',
}

/**
 * A Stale List card's decision. Archive and mark as Collection are the List owner's existing List archive
 * and List kind writes, refused for anyone else; open and keep write nothing. The List must be in the org
 * and the user must belong to it.
 */
export async function applyStaleListDecision(
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: { orgId: string; listId: string; decision: StaleListDecision },
): Promise<StaleListDecisionResult> {
  const userId = String(user._id)
  const listId = ctx.db.normalizeId('teams', args.listId)
  const list = listId ? await ctx.db.get(listId) : null
  if (!list || list.orgId !== args.orgId) throw new Error('List not found')
  if (!includes(list.memberIds, userId) && !includes(list.ownerIds, userId)) throw new Error('Access denied')

  const ownerRefusal = OWNER_REFUSAL[args.decision]
  if (ownerRefusal !== undefined && !includes(list.ownerIds, userId)) throw new Error(ownerRefusal)

  if (args.decision === STALE_LIST_DECISION.archive) {
    await archiveTeamForUser(ctx, { userId, teamId: String(list._id) })
  }
  if (args.decision === STALE_LIST_DECISION.markCollection) {
    await renameTeamForUser(ctx, { userId, teamId: String(list._id), kind: 'collection' })
  }
  return { ok: true, decision: args.decision, listId: String(list._id) }
}
