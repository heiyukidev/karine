import { compact, filter, includes, map, uniq } from 'lodash'
import { loadUserIdsForTeam } from './teamMemberLinks'
import type { QueryCtx } from '../_generated/server'

type DbReader = QueryCtx['db']

export type ReminderNotifyRecipient = {
  userId: string
  includeArchive: boolean
}

export async function resolveReminderNotifyRecipients(
  ctx: { db: DbReader },
  args: { teamId: string; ownerId: string },
): Promise<ReminderNotifyRecipient[]> {
  const memberIds = await loadUserIdsForTeam(ctx, args.teamId)
  const userIds = uniq(filter(compact([...memberIds, args.ownerId]), (userId) => userId !== ''))
  return map(userIds, (userId) => ({
    userId,
    includeArchive: includes([args.ownerId], userId),
  }))
}
