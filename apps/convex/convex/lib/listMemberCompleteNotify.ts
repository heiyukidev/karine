import { compact, filter, get, map, trim, uniq } from 'lodash'
import { internal } from '../_generated/api'
import { loadUserIdsForTeam } from './teamMemberLinks'
import type { MutationCtx, QueryCtx } from '../_generated/server'

type DbReader = QueryCtx['db']

export type ListMemberCompleteNotifyKind = 'complete' | 'uncomplete'

export type ListMemberCompleteRecipient = {
  userId: string
}

export type ScheduleListMemberCompleteNotifyArgs = {
  teamId: string
  ownerId: string
  actorUserId: string
  taskId: string
  taskTitle: string
  kind: ListMemberCompleteNotifyKind
}

export const shouldSkipListMemberCompleteNotify = (args: { teamId: string; actorUserId: string }): boolean => {
  if (trim(get(args, 'actorUserId', '')) === '') return true
  if (trim(get(args, 'teamId', '')) === '') return true
  return false
}

export async function resolveListMemberCompleteRecipients(
  ctx: { db: DbReader },
  args: { teamId: string; ownerId: string; actorUserId: string },
): Promise<ListMemberCompleteRecipient[]> {
  const memberIds = await loadUserIdsForTeam(ctx, args.teamId)
  const userIds = uniq(
    filter(compact([...memberIds, args.ownerId]), (userId) => userId !== '' && userId !== args.actorUserId),
  )
  return map(userIds, (userId) => ({ userId }))
}

export const LIST_MEMBER_COMPLETE_NOTIFY_COOLDOWN_MS = 10 * 60 * 1000
export const LIST_MEMBER_COMPLETE_NOTIFIES_PER_HOUR = 20

// Each notify can be an email, and toggling done/undone or making new tasks is free, so one actor notifies about one
// task at most once per cooldown, and about all tasks at most a fixed number of times an hour.
const claimCompleteNotifySlot = async (ctx: MutationCtx, actorUserId: string, taskId: string): Promise<boolean> => {
  const now = Date.now()
  const existing = await ctx.db
    .query('listMemberCompleteNotifyCooldowns')
    .withIndex('by_actorUserId_taskId', (q) => q.eq('actorUserId', actorUserId).eq('taskId', taskId))
    .unique()
  if (existing && now - existing.lastSentAt < LIST_MEMBER_COMPLETE_NOTIFY_COOLDOWN_MS) return false
  const sentThisHour = await ctx.db
    .query('listMemberCompleteNotifyCooldowns')
    .withIndex('by_actorUserId_lastSentAt', (q) =>
      q.eq('actorUserId', actorUserId).gte('lastSentAt', now - 60 * 60 * 1000),
    )
    .take(LIST_MEMBER_COMPLETE_NOTIFIES_PER_HOUR)
  if (sentThisHour.length >= LIST_MEMBER_COMPLETE_NOTIFIES_PER_HOUR) return false
  if (existing) {
    await ctx.db.patch(existing._id, { lastSentAt: now })
  } else {
    await ctx.db.insert('listMemberCompleteNotifyCooldowns', { actorUserId, taskId, lastSentAt: now })
  }
  return true
}

export async function scheduleListMemberCompleteNotify(
  ctx: MutationCtx,
  args: ScheduleListMemberCompleteNotifyArgs,
): Promise<void> {
  if (shouldSkipListMemberCompleteNotify({ teamId: args.teamId, actorUserId: args.actorUserId })) return
  const scheduler = ctx.scheduler
  if (!scheduler) return
  if (!(await claimCompleteNotifySlot(ctx, args.actorUserId, args.taskId))) return

  await scheduler.runAfter(0, internal.listMemberCompleteNotify.sendListMemberCompleteNotify, {
    teamId: args.teamId,
    ownerId: args.ownerId,
    actorUserId: args.actorUserId,
    taskId: args.taskId,
    taskTitle: args.taskTitle,
    kind: args.kind,
  })
}
