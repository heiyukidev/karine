import type { Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

export type ListShareHistoryEventType = 'share' | 'unshare'

export type ListShareHistoryMetadata = Record<string, string | number | boolean | null>

export const appendListShareHistory = async (
  ctx: MutationCtx,
  args: {
    teamId: Id<'teams'>
    actorUserId: string
    eventType: ListShareHistoryEventType
    metadata?: ListShareHistoryMetadata
  },
): Promise<void> => {
  await ctx.db.insert('listShareHistory', {
    teamId: args.teamId,
    actorUserId: args.actorUserId,
    createdAt: Date.now(),
    eventType: args.eventType,
    metadata: args.metadata,
  })
}
