import { compact, first, get, map, max, sum, sumBy, tail, trim } from 'lodash'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { buildTaskEditUrl } from './taskPublicLink'
import { getDocById } from './getDocById'

export const SHARE_UPDATE_DEBOUNCE_MS = 10 * 60 * 1000

export type ShareUpdateChannel = 'push' | 'email' | 'both'

export type ShareNotifyDebounceCounts = {
  fieldEditCount: number
  attachmentAddCount: number
  attachmentRemoveCount: number
  myDoneCount: number
  myDoneClearCount: number
  placeCount: number
}

export type ShareNotifyEventType =
  | 'field_edit'
  | 'attachment_add'
  | 'attachment_remove'
  | 'my_done'
  | 'my_done_clear'
  | 'place'

const EMPTY_COUNTS: ShareNotifyDebounceCounts = {
  fieldEditCount: 0,
  attachmentAddCount: 0,
  attachmentRemoveCount: 0,
  myDoneCount: 0,
  myDoneClearCount: 0,
  placeCount: 0,
}

const NOTIFY_EVENT_COUNT_KEY: Record<ShareNotifyEventType, keyof ShareNotifyDebounceCounts> = {
  field_edit: 'fieldEditCount',
  attachment_add: 'attachmentAddCount',
  attachment_remove: 'attachmentRemoveCount',
  my_done: 'myDoneCount',
  my_done_clear: 'myDoneClearCount',
  place: 'placeCount',
}

type ShareNotifyDebounceRow = Doc<'taskShareNotifyDebounces'>

export const resolveShareUpdateChannel = (user: Doc<'users'>): ShareUpdateChannel => user.shareUpdateChannel ?? 'push'

export const userHasRegisteredPushTokens = (user: Doc<'users'>): boolean => {
  const tokens = user.expoNotificationTokens
  return Array.isArray(tokens) && tokens.length > 0
}

export const resolveShareNotifyDelivery = (args: {
  channel: ShareUpdateChannel
  user: Doc<'users'>
  resendConfigured: boolean
}): { sendPush: boolean; sendEmail: boolean } => {
  const hasPush = userHasRegisteredPushTokens(args.user)
  const hasEmail = args.resendConfigured && trim(args.user.email) !== ''

  if (args.channel === 'both') {
    return { sendPush: hasPush, sendEmail: hasEmail }
  }
  if (args.channel === 'email') {
    if (hasEmail) return { sendPush: false, sendEmail: true }
    return { sendPush: hasPush, sendEmail: false }
  }
  if (hasPush) return { sendPush: true, sendEmail: false }
  return { sendPush: false, sendEmail: hasEmail }
}

export const buildShareUpdateSummaryLines = (counts: ShareNotifyDebounceCounts): string[] => {
  const lines = compact([
    counts.fieldEditCount > 0 ? `${counts.fieldEditCount} field update${counts.fieldEditCount === 1 ? '' : 's'}` : null,
    counts.attachmentAddCount > 0
      ? `${counts.attachmentAddCount} attachment${counts.attachmentAddCount === 1 ? '' : 's'} added`
      : null,
    counts.attachmentRemoveCount > 0
      ? `${counts.attachmentRemoveCount} attachment${counts.attachmentRemoveCount === 1 ? '' : 's'} removed`
      : null,
    counts.myDoneCount > 0 ? `${counts.myDoneCount} delegate marked done` : null,
    counts.myDoneClearCount > 0 ? `${counts.myDoneClearCount} delegate cleared done` : null,
    counts.placeCount > 0 ? `${counts.placeCount} placement update${counts.placeCount === 1 ? '' : 's'}` : null,
  ])
  return lines
}

export const buildShareUpdateSummaryBody = (counts: ShareNotifyDebounceCounts): string => {
  const lines = buildShareUpdateSummaryLines(counts)
  if (lines.length === 0) return 'Shared task activity'
  return lines.join(', ')
}

export const totalShareNotifyEventCount = (counts: ShareNotifyDebounceCounts): number =>
  sum([
    counts.fieldEditCount,
    counts.attachmentAddCount,
    counts.attachmentRemoveCount,
    counts.myDoneCount,
    counts.myDoneClearCount,
    counts.placeCount,
  ])

const mergeDebounceCounts = (rows: ShareNotifyDebounceRow[]): ShareNotifyDebounceCounts => ({
  fieldEditCount: sumBy(rows, 'fieldEditCount'),
  attachmentAddCount: sumBy(rows, 'attachmentAddCount'),
  attachmentRemoveCount: sumBy(rows, 'attachmentRemoveCount'),
  myDoneCount: sumBy(rows, 'myDoneCount'),
  myDoneClearCount: sumBy(rows, 'myDoneClearCount'),
  placeCount: sumBy(rows, 'placeCount'),
})

const incrementCounts = (
  counts: ShareNotifyDebounceCounts,
  eventType: ShareNotifyEventType,
  incrementBy: number,
): ShareNotifyDebounceCounts => {
  const key = NOTIFY_EVENT_COUNT_KEY[eventType]
  return { ...counts, [key]: get(counts, key) + incrementBy }
}

const findShareNotifyDebounceRow = async (
  ctx: MutationCtx,
  ownerUserId: string,
  taskId: Id<'tasks'>,
): Promise<ShareNotifyDebounceRow | null> => {
  const rows = await ctx.db
    .query('taskShareNotifyDebounces')
    .withIndex('by_ownerUserId_taskId', (q) => q.eq('ownerUserId', ownerUserId).eq('taskId', taskId))
    .collect()

  if (rows.length === 0) return null

  const primary = first(rows)!
  if (rows.length === 1) return primary

  const mergedCounts = mergeDebounceCounts(rows)
  const mergedFlushAt = max(map(rows, 'flushAt')) ?? primary.flushAt
  await ctx.db.patch(primary._id, { ...mergedCounts, flushAt: mergedFlushAt })
  for (const extra of tail(rows)) {
    await ctx.db.delete(extra._id)
  }
  return { ...primary, ...mergedCounts, flushAt: mergedFlushAt }
}

export const enqueueShareUpdateNotify = async (
  ctx: MutationCtx,
  args: {
    ownerUserId: string
    taskId: Id<'tasks'>
    eventType: ShareNotifyEventType
    incrementBy?: number
  },
): Promise<void> => {
  const incrementBy = args.incrementBy ?? 1
  const flushAt = Date.now() + SHARE_UPDATE_DEBOUNCE_MS
  const existing = await findShareNotifyDebounceRow(ctx, args.ownerUserId, args.taskId)

  if (existing) {
    await ctx.db.patch(existing._id, {
      flushAt,
      ...incrementCounts(
        {
          fieldEditCount: existing.fieldEditCount,
          attachmentAddCount: existing.attachmentAddCount,
          attachmentRemoveCount: existing.attachmentRemoveCount,
          myDoneCount: existing.myDoneCount,
          myDoneClearCount: existing.myDoneClearCount,
          placeCount: existing.placeCount,
        },
        args.eventType,
        incrementBy,
      ),
    })
  } else {
    await ctx.db.insert('taskShareNotifyDebounces', {
      ownerUserId: args.ownerUserId,
      taskId: args.taskId,
      flushAt,
      ...incrementCounts(EMPTY_COUNTS, args.eventType, incrementBy),
    })
  }

  await ctx.scheduler.runAfter(SHARE_UPDATE_DEBOUNCE_MS, internal.taskShareNotify.flushShareUpdateNotify, {
    ownerUserId: args.ownerUserId,
    taskId: args.taskId,
    flushAt,
  })
}

export const flushShareUpdateNotifyHandler = async (
  ctx: MutationCtx,
  args: { ownerUserId: string; taskId: Id<'tasks'>; flushAt: number },
): Promise<void> => {
  const pending = await findShareNotifyDebounceRow(ctx, args.ownerUserId, args.taskId)

  if (!pending || pending.flushAt !== args.flushAt) return

  const counts: ShareNotifyDebounceCounts = {
    fieldEditCount: pending.fieldEditCount,
    attachmentAddCount: pending.attachmentAddCount,
    attachmentRemoveCount: pending.attachmentRemoveCount,
    myDoneCount: pending.myDoneCount,
    myDoneClearCount: pending.myDoneClearCount,
    placeCount: pending.placeCount,
  }

  await ctx.db.delete(pending._id)

  if (totalShareNotifyEventCount(counts) === 0) return

  const owner = await getDocById(ctx, 'users', args.ownerUserId)
  if (!owner) return

  const task = await ctx.db.get(args.taskId)
  if (!task) return

  const team = await getDocById(ctx, 'teams', task.teamId)
  if (!team) return

  const channel = resolveShareUpdateChannel(owner)
  const resendConfigured = trim(process.env.RESEND_API_KEY ?? '') !== ''
  const delivery = resolveShareNotifyDelivery({ channel, user: owner, resendConfigured })
  const summaryBody = buildShareUpdateSummaryBody(counts)
  const taskUrl = buildTaskEditUrl(team.orgId, task._id as string)

  if (delivery.sendPush) {
    await ctx.scheduler.runAfter(0, internal.notifications.sendNotificationToUser, {
      userId: owner._id,
      title: task.title,
      body: summaryBody,
      data: {
        taskId: task._id as string,
        type: 'share_update',
        taskUrl,
      },
    })
  }

  if (delivery.sendEmail) {
    await ctx.scheduler.runAfter(0, internal.taskShareNotifyEmail.sendShareUpdateEmail, {
      toEmail: owner.email,
      taskTitle: task.title,
      summaryBody,
      taskUrl,
    })
  }

  if (!delivery.sendPush && !delivery.sendEmail) {
    console.warn('share_update_notify_undeliverable', {
      ownerUserId: args.ownerUserId,
      taskId: args.taskId,
      channel,
    })
  }
}
