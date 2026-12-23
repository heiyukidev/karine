import { ConvexError } from 'convex/values'
import { get, includes, isEqual, map, pick } from 'lodash'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { getUserTeamIds } from './auth'
import { assertAcceptedContactForShare } from './contactAssert'
import { scheduleDomainEvent } from './productAnalytics'
import {
  assertOwnerCanWriteTask,
  assertTaskOwner,
  DELEGATE_EDITABLE_FIELDS,
  getMembershipSummaryForTask,
  getTaskMembershipForUser,
  isTaskOwner,
  taskForReader,
} from './taskShareAuthz'
import { enqueueShareUpdateNotify } from './taskShareNotify'
import { getDocById } from './getDocById'

export const collectDescendantTaskIds = async (
  ctx: QueryCtx | MutationCtx,
  rootTaskId: Id<'tasks'>,
): Promise<Id<'tasks'>[]> => {
  const result: Id<'tasks'>[] = [rootTaskId]
  const queue: Id<'tasks'>[] = [rootTaskId]

  while (queue.length > 0) {
    const current = queue.shift()!
    const children = await ctx.db
      .query('tasks')
      .withIndex('by_parentId', (q) => q.eq('parentId', current))
      .collect()

    for (const child of children) {
      result.push(child._id)
      queue.push(child._id)
    }
  }

  return result
}

export type TaskShareHistoryEventType =
  | 'field_edit'
  | 'attachment_add'
  | 'attachment_remove'
  | 'my_done'
  | 'my_done_clear'
  | 'share'
  | 'unshare'
  | 'place'

export type TaskShareHistoryMetadata = Record<string, string | number | boolean | null>

export const appendTaskShareHistory = async (
  ctx: MutationCtx,
  args: {
    taskId: Id<'tasks'>
    actorUserId: string
    eventType: TaskShareHistoryEventType
    metadata?: TaskShareHistoryMetadata
  },
): Promise<void> => {
  await ctx.db.insert('taskShareHistory', {
    taskId: args.taskId,
    actorUserId: args.actorUserId,
    createdAt: Date.now(),
    eventType: args.eventType,
    metadata: args.metadata,
  })
}

export const recordDelegateFieldEditHistory = async (
  ctx: MutationCtx,
  args: {
    task: Doc<'tasks'>
    actorUserId: string
    before: Pick<Doc<'tasks'>, 'title' | 'description' | 'dueTime' | 'endTime' | 'tagIds'>
    after: Pick<Doc<'tasks'>, 'title' | 'description' | 'dueTime' | 'endTime' | 'tagIds'>
  },
): Promise<number> => {
  let changedCount = 0
  for (const field of DELEGATE_EDITABLE_FIELDS) {
    const beforeValue = get(args.before, field)
    const afterValue = get(args.after, field)
    if (isEqual(beforeValue, afterValue)) continue

    changedCount += 1
    await appendTaskShareHistory(ctx, {
      taskId: args.task._id,
      actorUserId: args.actorUserId,
      eventType: 'field_edit',
      metadata: { field },
    })
  }
  return changedCount
}

export const snapshotDelegateEditableFields = (
  task: Doc<'tasks'>,
): Pick<Doc<'tasks'>, 'title' | 'description' | 'dueTime' | 'endTime' | 'tagIds'> =>
  pick(task, DELEGATE_EDITABLE_FIELDS)

const findTaskById = async (ctx: QueryCtx | MutationCtx, taskId: string): Promise<Doc<'tasks'> | null> => {
  try {
    return await getDocById(ctx, 'tasks', taskId)
  } catch {
    return null
  }
}

const membershipPlacementTeamId = (inviteeTeamIds: string[], taskTeamId: string): string | null =>
  includes(inviteeTeamIds, taskTeamId) ? taskTeamId : null

export const shareToContactHandler = async (
  ctx: MutationCtx,
  args: { taskId: string; contactId: Id<'contacts'> },
  user: Doc<'users'>,
): Promise<{ sharedTaskCount: number }> => {
  const task = await findTaskById(ctx, args.taskId)
  if (!task) throw new ConvexError('That task is no longer here.')
  await assertOwnerCanWriteTask(ctx, user, task)

  const contact = await assertAcceptedContactForShare(ctx, args.contactId, user._id as string)
  const inviteeUserId = contact.inviteeUserId!
  const inviteeTeamIds = await getUserTeamIds(ctx, inviteeUserId)

  const subtreeTaskIds = await collectDescendantTaskIds(ctx, task._id)
  const now = Date.now()
  let sharedTaskCount = 0

  for (const subtreeTaskId of subtreeTaskIds) {
    const subtreeTask = subtreeTaskId === task._id ? task : ((await ctx.db.get(subtreeTaskId)) as Doc<'tasks'> | null)
    if (!subtreeTask) continue

    const placementTeamId = membershipPlacementTeamId(inviteeTeamIds, subtreeTask.teamId)
    const existing = await getTaskMembershipForUser(ctx, subtreeTaskId, inviteeUserId)
    const source = subtreeTaskId === task._id ? 'direct' : 'subtree_inherit'

    if (existing) {
      const patch: Record<string, unknown> = {
        grantedAt: now,
        grantedByUserId: user._id as string,
        source: existing.source === 'subtree_inherit' && source === 'direct' ? 'direct' : (existing.source ?? source),
      }
      if (existing.teamId === null && placementTeamId !== null) {
        patch.teamId = placementTeamId
      }
      await ctx.db.patch(existing._id, patch)
    } else {
      await ctx.db.insert('taskMemberships', {
        taskId: subtreeTaskId,
        userId: inviteeUserId,
        teamId: placementTeamId,
        grantedByUserId: user._id as string,
        grantedAt: now,
        source,
      })
      sharedTaskCount += 1
    }
  }

  await scheduleDomainEvent(ctx, {
    distinctId: user._id as string,
    event: 'task_shared',
    properties: {
      task_id: task._id as string,
      contact_id: contact._id as string,
      same_list: includes(inviteeTeamIds, task.teamId),
      source: 'direct',
    },
  })

  await appendTaskShareHistory(ctx, {
    taskId: task._id,
    actorUserId: user._id as string,
    eventType: 'share',
    metadata: { contact_id: contact._id as string },
  })

  return { sharedTaskCount }
}

const removeDelegateMemberships = async (ctx: MutationCtx, taskId: Id<'tasks'>, userId: string): Promise<number> => {
  const subtreeTaskIds = await collectDescendantTaskIds(ctx, taskId)
  let removedMembershipCount = 0

  for (const subtreeTaskId of subtreeTaskIds) {
    const existing = await getTaskMembershipForUser(ctx, subtreeTaskId, userId)
    if (!existing) continue
    await ctx.db.delete(existing._id)
    removedMembershipCount += 1
  }

  return removedMembershipCount
}

export const unshareFromUserHandler = async (
  ctx: MutationCtx,
  args: { taskId: string; userId: string },
  user: Doc<'users'>,
): Promise<{ removedMembershipCount: number }> => {
  const task = await findTaskById(ctx, args.taskId)
  if (!task) throw new ConvexError('That task is no longer here.')
  assertTaskOwner(user._id as string, task)

  const removedMembershipCount = await removeDelegateMemberships(ctx, task._id, args.userId)

  await scheduleDomainEvent(ctx, {
    distinctId: user._id as string,
    event: 'task_unshared',
    properties: {
      task_id: task._id as string,
      delegate_user_id: args.userId,
    },
  })

  await appendTaskShareHistory(ctx, {
    taskId: task._id,
    actorUserId: user._id as string,
    eventType: 'unshare',
    metadata: { user_id: args.userId },
  })

  return { removedMembershipCount }
}

export const unshareFromContactHandler = async (
  ctx: MutationCtx,
  args: { taskId: string; contactId: Id<'contacts'> },
  user: Doc<'users'>,
): Promise<{ removedMembershipCount: number }> => {
  const task = await findTaskById(ctx, args.taskId)
  if (!task) throw new ConvexError('That task is no longer here.')
  assertTaskOwner(user._id as string, task)

  const contact = await assertAcceptedContactForShare(ctx, args.contactId, user._id as string)
  const inviteeUserId = contact.inviteeUserId!

  const removedMembershipCount = await removeDelegateMemberships(ctx, task._id, inviteeUserId)

  await scheduleDomainEvent(ctx, {
    distinctId: user._id as string,
    event: 'task_unshared',
    properties: {
      task_id: task._id as string,
      contact_id: contact._id as string,
    },
  })

  await appendTaskShareHistory(ctx, {
    taskId: task._id,
    actorUserId: user._id as string,
    eventType: 'unshare',
    metadata: { contact_id: contact._id as string },
  })

  return { removedMembershipCount }
}

export const placeMembershipHandler = async (
  ctx: MutationCtx,
  args: { taskId: string; teamId: string },
  user: Doc<'users'>,
): Promise<Doc<'tasks'> | null> => {
  const task = await findTaskById(ctx, args.taskId)
  if (!task) throw new ConvexError('That task is no longer here.')

  const membership = await getTaskMembershipForUser(ctx, task._id, user._id as string)
  if (!membership) throw new ConvexError('Access denied')

  const teamIds = await getUserTeamIds(ctx, user._id as string)
  if (!includes(teamIds, args.teamId)) throw new ConvexError("You can't place this task on that list.")

  if (membership.teamId === args.teamId) {
    return taskForReader(user._id as string, task)
  }

  await ctx.db.patch(membership._id, { teamId: args.teamId })

  await scheduleDomainEvent(ctx, {
    distinctId: user._id as string,
    event: 'task_membership_placed',
    properties: {
      task_id: task._id as string,
      team_id: args.teamId,
    },
  })

  await appendTaskShareHistory(ctx, {
    taskId: task._id,
    actorUserId: user._id as string,
    eventType: 'place',
    metadata: { team_id: args.teamId },
  })

  await enqueueShareUpdateNotify(ctx, {
    ownerUserId: task.ownerId,
    taskId: task._id,
    eventType: 'place',
  })

  return taskForReader(user._id as string, task)
}

export const dropMyMembershipHandler = async (
  ctx: MutationCtx,
  args: { taskId: string },
  user: Doc<'users'>,
): Promise<void> => {
  const task = await findTaskById(ctx, args.taskId)
  if (!task) throw new ConvexError('That task is no longer here.')
  if (isTaskOwner(user._id as string, task)) throw new ConvexError("You can't leave a task you own.")

  const membership = await getTaskMembershipForUser(ctx, task._id, user._id as string)
  if (!membership) throw new ConvexError('Access denied')

  await ctx.db.delete(membership._id)
}

export const toggleMyDoneHandler = async (
  ctx: MutationCtx,
  args: { taskId: string; myDone: boolean },
  user: Doc<'users'>,
): Promise<{ myDoneAt: number | null }> => {
  const task = await findTaskById(ctx, args.taskId)
  if (!task) throw new ConvexError('That task is no longer here.')

  const membership = await getTaskMembershipForUser(ctx, task._id, user._id as string)
  if (!membership) throw new ConvexError('Access denied')

  const myDoneAt = args.myDone ? Date.now() : undefined
  await ctx.db.patch(membership._id, { myDoneAt })

  await scheduleDomainEvent(ctx, {
    distinctId: user._id as string,
    event: 'task_my_done_toggled',
    properties: {
      task_id: task._id as string,
      my_done: args.myDone,
    },
  })

  await appendTaskShareHistory(ctx, {
    taskId: task._id,
    actorUserId: user._id as string,
    eventType: args.myDone ? 'my_done' : 'my_done_clear',
  })

  await enqueueShareUpdateNotify(ctx, {
    ownerUserId: task.ownerId,
    taskId: task._id,
    eventType: args.myDone ? 'my_done' : 'my_done_clear',
  })

  return { myDoneAt: myDoneAt ?? null }
}

export const copyParentMembershipsToChild = async (
  ctx: MutationCtx,
  parentTaskId: Id<'tasks'>,
  childTaskId: Id<'tasks'>,
): Promise<void> => {
  const parentMemberships = await ctx.db
    .query('taskMemberships')
    .withIndex('by_taskId', (q) => q.eq('taskId', parentTaskId))
    .collect()

  const now = Date.now()
  for (const parentMembership of parentMemberships) {
    const existing = await getTaskMembershipForUser(ctx, childTaskId, parentMembership.userId)
    if (existing) continue

    await ctx.db.insert('taskMemberships', {
      taskId: childTaskId,
      userId: parentMembership.userId,
      teamId: parentMembership.teamId,
      grantedByUserId: parentMembership.grantedByUserId,
      grantedAt: now,
      source: 'subtree_inherit',
    })
  }
}

export const getShareStateForTaskHandler = async (ctx: QueryCtx, args: { taskId: string }, user: Doc<'users'>) => {
  const task = await findTaskById(ctx, args.taskId)
  if (!task) return null

  const teamIds = await getUserTeamIds(ctx, user._id as string)
  const isOwner = isTaskOwner(user._id as string, task)
  const membership = await getTaskMembershipForUser(ctx, task._id, user._id as string)
  const canRead = includes(teamIds, task.teamId) || membership !== null
  if (!canRead) return null

  const memberships = isOwner
    ? await ctx.db
        .query('taskMemberships')
        .withIndex('by_taskId', (q) => q.eq('taskId', task._id))
        .collect()
    : membership
      ? [membership]
      : []

  const summary = isOwner ? await getMembershipSummaryForTask(ctx, task) : null

  return {
    isOwner,
    myMembership: membership,
    memberships: map(memberships, (row) => ({
      _id: row._id,
      userId: row.userId,
      teamId: row.teamId,
      myDoneAt: row.myDoneAt,
      source: row.source,
      grantedAt: row.grantedAt,
    })),
    myDoneCount: summary?.myDoneCount ?? 0,
    totalDelegateCount: summary?.totalCount ?? 0,
    canDelegateEdit: membership !== null && !isOwner,
  }
}

export const listDelegatesForTaskHandler = async (ctx: QueryCtx, args: { taskId: string }, user: Doc<'users'>) => {
  const task = await findTaskById(ctx, args.taskId)
  if (!task) return []
  await assertOwnerCanWriteTask(ctx, user, task)

  const memberships = await ctx.db
    .query('taskMemberships')
    .withIndex('by_taskId', (q) => q.eq('taskId', task._id))
    .collect()

  return map(memberships, (row) => ({
    _id: row._id,
    userId: row.userId,
    teamId: row.teamId,
    myDoneAt: row.myDoneAt,
    source: row.source,
    grantedAt: row.grantedAt,
  }))
}

export const listShareHistoryForTaskHandler = async (ctx: QueryCtx, args: { taskId: string }, user: Doc<'users'>) => {
  const task = await findTaskById(ctx, args.taskId)
  if (!task) throw new ConvexError('Access denied')
  await assertOwnerCanWriteTask(ctx, user, task)

  const rows = await ctx.db
    .query('taskShareHistory')
    .withIndex('by_taskId_createdAt', (q) => q.eq('taskId', task._id))
    .collect()

  return map(rows, (row) => ({
    _id: row._id,
    actorUserId: row.actorUserId,
    createdAt: row.createdAt,
    eventType: row.eventType,
    metadata: row.metadata,
  }))
}
