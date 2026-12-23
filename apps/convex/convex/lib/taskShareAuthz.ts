import { compact, difference, every, filter, flatMap, includes, map, omit, uniq, uniqBy } from 'lodash'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { getUserTeamIds } from './auth'
import { getDocById } from './getDocById'

export const isTaskOwner = (userId: string, task: { ownerId: string }): boolean => task.ownerId === userId

/** Only the owner reads a Task's public link token. Anyone else it's shared with gets the Task without it. */
export const taskForReader = (userId: string, task: Doc<'tasks'>): Doc<'tasks'> =>
  isTaskOwner(userId, task) ? task : omit(task, 'publicToken')

export const getTaskMembershipForUser = async (ctx: QueryCtx | MutationCtx, taskId: Id<'tasks'>, userId: string) => {
  return await ctx.db
    .query('taskMemberships')
    .withIndex('by_taskId_userId', (q) => q.eq('taskId', taskId).eq('userId', userId))
    .first()
}

export const userCanReadTask = async (
  ctx: QueryCtx | MutationCtx,
  userId: string,
  task: Doc<'tasks'>,
  teamIds: string[],
): Promise<boolean> => {
  if (includes(teamIds, task.teamId)) return true
  const membership = await getTaskMembershipForUser(ctx, task._id, userId)
  return membership !== null
}

export const userCanDelegateEdit = async (
  ctx: QueryCtx | MutationCtx,
  userId: string,
  task: Doc<'tasks'>,
): Promise<boolean> => {
  if (isTaskOwner(userId, task)) return false
  const membership = await getTaskMembershipForUser(ctx, task._id, userId)
  return membership !== null
}

export const assertTaskOwner = (userId: string, task: { ownerId: string }): void => {
  if (!isTaskOwner(userId, task)) throw new Error('Access denied')
}

export const assertOwnerCanWriteTask = async (
  ctx: QueryCtx | MutationCtx,
  user: { _id: string },
  task: { ownerId: string; teamId: string },
): Promise<{ teamIds: string[] }> => {
  assertTaskOwner(user._id, task)
  const teamIds = await getUserTeamIds(ctx, user._id)
  if (!includes(teamIds, task.teamId)) throw new Error('Access denied')
  return { teamIds }
}

/**
 * List member Complete (ADR-0019). A Series can span Lists because a move changes only the head, so the
 * caller passes every row the Complete or Uncomplete names or writes, and the user must be on each row's List.
 */
export const assertListMemberCanCompleteRows = async (
  ctx: QueryCtx | MutationCtx,
  user: { _id: string },
  rows: { teamId: string }[],
): Promise<void> => {
  const teamIds = await getUserTeamIds(ctx, user._id)
  if (!every(rows, (row) => includes(teamIds, row.teamId))) throw new Error('Access denied')
}

export const assertCanReadTask = async (
  ctx: QueryCtx | MutationCtx,
  userId: string,
  task: Doc<'tasks'>,
  teamIds: string[],
): Promise<void> => {
  if (!(await userCanReadTask(ctx, userId, task, teamIds))) {
    throw new Error('Access denied')
  }
}

export const DELEGATE_EDITABLE_FIELDS = ['title', 'description', 'dueTime', 'endTime', 'tagIds'] as const

export const assertDelegateCanSetTagIds = async (
  ctx: QueryCtx | MutationCtx,
  userId: string,
  task: Doc<'tasks'>,
  requestedTagIds: string[],
): Promise<void> => {
  const existingTagIds = task.tagIds ?? []
  const added = difference(requestedTagIds, existingTagIds)
  const removed = difference(existingTagIds, requestedTagIds)
  const changedTagIds = [...added, ...removed]
  if (changedTagIds.length === 0) return

  const tags = await Promise.all(map(changedTagIds, (tagId) => getDocById(ctx, 'tags', tagId)))
  for (const tag of tags) {
    if (!tag || tag.ownerId !== userId) {
      throw new Error('Access denied')
    }
  }
}

export const userCanEditTaskAttachments = async (
  ctx: QueryCtx | MutationCtx,
  userId: string,
  task: Doc<'tasks'>,
  teamIds: string[],
): Promise<boolean> => {
  if (isTaskOwner(userId, task) && includes(teamIds, task.teamId)) return true
  return userCanDelegateEdit(ctx, userId, task)
}

export const loadTasksByIds = async (ctx: QueryCtx | MutationCtx, taskIds: Id<'tasks'>[]) => {
  const tasks = await Promise.all(map(taskIds, (taskId) => ctx.db.get(taskId)))
  return compact(tasks)
}

export const loadPlacedMembershipTasksForTeams = async (
  ctx: QueryCtx,
  userId: string,
  teamIds: string[],
): Promise<Doc<'tasks'>[]> => {
  if (teamIds.length === 0) return []

  const membershipsByTeam = await Promise.all(
    map(teamIds, (teamId) =>
      ctx.db
        .query('taskMemberships')
        .withIndex('by_userId_teamId', (q) => q.eq('userId', userId).eq('teamId', teamId))
        .collect(),
    ),
  )

  const taskIds = uniq(map(flatMap(membershipsByTeam), (membership) => membership.taskId as string))
  const tasks = await Promise.all(map(taskIds, (taskId) => getDocById(ctx, 'tasks', taskId)))
  return map(compact(tasks), (task) => taskForReader(userId, task))
}

export const loadSharedInboxTasksForUser = async (ctx: QueryCtx, userId: string): Promise<Doc<'tasks'>[]> => {
  const memberships = await ctx.db
    .query('taskMemberships')
    .withIndex('by_userId_teamId', (q) => q.eq('userId', userId).eq('teamId', null))
    .collect()

  const taskIds = uniq(map(memberships, (membership) => membership.taskId as string))
  const tasks = await Promise.all(map(taskIds, (taskId) => getDocById(ctx, 'tasks', taskId)))
  return map(compact(tasks), (task) => taskForReader(userId, task))
}

export const loadPlacedMembershipTaskIdSet = async (
  ctx: QueryCtx,
  userId: string,
  teamIds: string[],
): Promise<Set<string>> => {
  const tasks = await loadPlacedMembershipTasksForTeams(ctx, userId, teamIds)
  return new Set(map(tasks, (task) => task._id as string))
}

export const unionTasksById = (originTasks: Doc<'tasks'>[], membershipTasks: Doc<'tasks'>[]): Doc<'tasks'>[] =>
  uniqBy([...originTasks, ...membershipTasks], (task) => task._id as string)

export const getMembershipSummaryForTask = async (
  ctx: QueryCtx | MutationCtx,
  task: Doc<'tasks'>,
): Promise<{ totalCount: number; myDoneCount: number }> => {
  const memberships = await ctx.db
    .query('taskMemberships')
    .withIndex('by_taskId', (q) => q.eq('taskId', task._id))
    .collect()

  return {
    totalCount: memberships.length,
    myDoneCount: filter(memberships, (membership) => membership.myDoneAt !== undefined).length,
  }
}
