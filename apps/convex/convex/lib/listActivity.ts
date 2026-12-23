import { compact, uniq } from 'lodash'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { getDocById } from './getDocById'

/**
 * Staleness is counted in days, so a List already stamped this recently is left alone. That keeps a burst of
 * Task edits from rewriting the List doc (and re-running every query that reads it) on each keystroke save.
 */
export const LIST_ACTIVITY_GRANULARITY_MS = 60_000

const findList = async (ctx: MutationCtx, teamId: string): Promise<Doc<'teams'> | null> => {
  try {
    return await getDocById(ctx, 'teams', teamId)
  } catch {
    return null
  }
}

/** **List last activity** stamp for every List a Task write touched (a move passes both Lists). */
export const stampListActivity = async (ctx: MutationCtx, teamIds: Array<string | null | undefined>) => {
  const now = Date.now()
  for (const teamId of uniq(compact(teamIds))) {
    const list = await findList(ctx, teamId)
    if (!list) continue
    if (list.lastActivityAt !== undefined && now - list.lastActivityAt < LIST_ACTIVITY_GRANULARITY_MS) continue
    await ctx.db.patch(list._id, { lastActivityAt: now })
  }
}
