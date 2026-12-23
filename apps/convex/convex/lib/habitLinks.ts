import { ConvexError } from 'convex/values'
import { compact, filter, flatMap, keyBy, map, uniq, uniqBy } from 'lodash'
import type { HabitPhase } from '@karine/task-logic/habit'
import { occurrenceWriteArgs } from '@karine/types/series'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { backfillLink } from './habitCounting'
import { listHabitHistory, loadOwnedHabit, type HabitHistoryPeriod } from './habitLedger'
import { loadSeries } from './series'
import { normalizeRecurrence } from './recurrence'
import { resolveLiveHead } from './seriesHead'
import { assertOwnerCanWriteTask, isTaskOwner } from './taskShareAuthz'
import { getDocById } from './getDocById'

export type HabitLinkForTask = {
  _id: Id<'habitLinks'>
  habitId: Id<'habits'>
  taskId: Id<'tasks'>
  counting: boolean
  habitTitle: string
  habitPhase: HabitPhase
  linkedAt: number
}

export type HabitLinkForHabit = {
  _id: Id<'habitLinks'>
  habitId: Id<'habits'>
  taskId: Id<'tasks'>
  counting: boolean
  taskTitle: string | null
  linkedAt: number
}

export type HabitThreadPeriod = Omit<HabitHistoryPeriod, 'checks'> & {
  checks: Array<HabitHistoryPeriod['checks'][number] & { taskTitle?: string | null }>
}

/** A check that a Complete of this Task wrote, on one of the viewer's Habits. */
export type HabitCheckForTask = {
  _id: Id<'habitChecks'>
  habitId: Id<'habits'>
  habitTitle: string
  at: number
  reversedAt?: number
}

const LINKS_PER_SIDE_LIMIT = 200

const TASK_THREAD_CHECK_LIMIT = 200

const findTask = async (ctx: QueryCtx | MutationCtx, taskId: string): Promise<Doc<'tasks'> | null> => {
  try {
    return await getDocById(ctx, 'tasks', taskId)
  } catch {
    return null
  }
}

const loadTaskIdentity = async (ctx: QueryCtx | MutationCtx, taskId: string) => {
  const { baseTaskId } = occurrenceWriteArgs(taskId, undefined)
  const task = await findTask(ctx, baseTaskId)
  if (!task) return null
  const series = await loadSeries(ctx, baseTaskId, task)
  if (!series) return null
  return { head: series.headTask, seriesId: series.rootTaskId as Id<'tasks'> }
}

const linksOfTask = async (ctx: QueryCtx | MutationCtx, seriesId: Id<'tasks'>) =>
  await ctx.db
    .query('habitLinks')
    .withIndex('by_taskId_and_habitId', (q) => q.eq('taskId', seriesId))
    .take(LINKS_PER_SIDE_LIMIT)

const loadOwnedLink = async (ctx: MutationCtx, user: Doc<'users'>, linkId: Id<'habitLinks'>) => {
  const link = await ctx.db.get(linkId)
  if (!link) throw new Error('Habit link not found')
  if (link.ownerId !== user._id) throw new Error('Access denied')
  return link
}

export const linkTaskToHabit = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: { taskId: string; habitId: Id<'habits'> },
): Promise<Id<'habitLinks'>> => {
  const habit = await loadOwnedHabit(ctx, user, args.habitId)
  const identity = await loadTaskIdentity(ctx, args.taskId)
  if (!identity) throw new Error('Task not found')
  await assertOwnerCanWriteTask(ctx, user, identity.head)
  if (identity.head.googleEvent) throw new ConvexError('habit_link_google_task')
  const team = await getDocById(ctx, 'teams', identity.head.teamId)
  if (!team || team.orgId !== habit.orgId) throw new ConvexError('habit_link_other_org')
  const existing = await ctx.db
    .query('habitLinks')
    .withIndex('by_taskId_and_habitId', (q) => q.eq('taskId', identity.seriesId).eq('habitId', habit._id))
    .first()
  if (existing) throw new ConvexError('habit_link_duplicate')
  // A new link does not count (back ADR-0023).
  return await ctx.db.insert('habitLinks', {
    ownerId: user._id,
    habitId: habit._id,
    taskId: identity.seriesId,
    counting: false,
  })
}

export const setHabitLinkCounting = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: { linkId: Id<'habitLinks'>; counting: boolean },
): Promise<void> => {
  const link = await loadOwnedLink(ctx, user, args.linkId)
  if (link.counting === args.counting) return
  await ctx.db.patch(link._id, { counting: args.counting })
  if (args.counting) await backfillLink(ctx, { ...link, counting: true })
}

export const unlinkHabitLink = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: { linkId: Id<'habitLinks'> },
): Promise<void> => {
  const link = await loadOwnedLink(ctx, user, args.linkId)
  await ctx.db.delete(link._id)
}

export const listLinksForTask = async (
  ctx: QueryCtx,
  user: Doc<'users'>,
  taskId: string,
): Promise<HabitLinkForTask[]> => {
  const identity = await loadTaskIdentity(ctx, taskId)
  if (!identity || !isTaskOwner(user._id, identity.head)) return []
  const links = filter(await linksOfTask(ctx, identity.seriesId), (link) => link.ownerId === user._id)
  return compact(
    await Promise.all(
      map(links, async (link) => {
        const habit = await ctx.db.get(link.habitId)
        if (!habit) return null
        return {
          _id: link._id,
          habitId: link.habitId,
          taskId: link.taskId,
          counting: link.counting,
          habitTitle: habit.title,
          habitPhase: habit.phase,
          linkedAt: link._creationTime,
        }
      }),
    ),
  )
}

export const listLinksForHabit = async (
  ctx: QueryCtx,
  user: Doc<'users'>,
  habitId: Id<'habits'>,
): Promise<HabitLinkForHabit[]> => {
  const habit = await loadOwnedHabit(ctx, user, habitId)
  const links = await ctx.db
    .query('habitLinks')
    .withIndex('by_habitId', (q) => q.eq('habitId', habit._id))
    .take(LINKS_PER_SIDE_LIMIT)
  return await Promise.all(
    map(links, async (link) => ({
      _id: link._id,
      habitId: link.habitId,
      taskId: link.taskId,
      counting: link.counting,
      taskTitle: await headTitleOf(ctx, link.taskId),
      linkedAt: link._creationTime,
    })),
  )
}

export const listChecksForTask = async (
  ctx: QueryCtx,
  user: Doc<'users'>,
  taskId: string,
): Promise<HabitCheckForTask[]> => {
  const identity = await loadTaskIdentity(ctx, taskId)
  if (!identity || !isTaskOwner(user._id, identity.head)) return []
  const rows = await ctx.db
    .query('habitChecks')
    .withIndex('by_source_taskId_and_at', (q) => q.eq('source.taskId', identity.seriesId))
    .order('desc')
    .take(TASK_THREAD_CHECK_LIMIT)
  const habits = keyBy(
    compact(await Promise.all(map(uniq(map(rows, 'habitId')), (habitId) => ctx.db.get(habitId)))),
    '_id',
  )
  return flatMap(rows, (row) => {
    const habit = habits[row.habitId]
    // A reassigned Task keeps the checks it wrote on the previous owner's Habits; those stay private to them.
    if (habit?.ownerId !== user._id) return []
    return [
      {
        _id: row._id,
        habitId: row.habitId,
        habitTitle: habit.title,
        at: row.at,
        ...(row.reversedAt !== undefined ? { reversedAt: row.reversedAt } : {}),
      },
    ]
  })
}

/** The Habit history, with the Task title on each check a Complete wrote so the source stays named after an unlink. */
export const listHabitThreadHistory = async (
  ctx: QueryCtx,
  user: Doc<'users'>,
  habitId: Id<'habits'>,
  nowMs: number,
): Promise<HabitThreadPeriod[]> => {
  const periods = await listHabitHistory(ctx, user, habitId, nowMs)
  const taskIds = uniq(
    compact(map(flatMap(periods, 'checks'), ({ source }) => (source.kind === 'taskComplete' ? source.taskId : null))),
  )
  const titles = new Map(await Promise.all(map(taskIds, async (id) => [id, await headTitleOf(ctx, id)] as const)))
  return map(periods, (period) => ({
    ...period,
    checks: map(period.checks, (check) =>
      check.source.kind === 'taskComplete' ? { ...check, taskTitle: titles.get(check.source.taskId) ?? null } : check,
    ),
  }))
}

/** Reads the root and the Series' active rows, which hold every live head, instead of the whole Series. */
const headTitleOf = async (ctx: QueryCtx, seriesId: Id<'tasks'>): Promise<string | null> => {
  const root = await findTask(ctx, seriesId)
  if (!root) return null
  if (!normalizeRecurrence(root.recurrence)?.rrule) return root.title
  const active = await ctx.db
    .query('tasks')
    .withIndex('by_recurrence_rootTaskId_and_status', (q) =>
      q.eq('recurrence.rootTaskId', seriesId).eq('status', 'active'),
    )
    .take(LINKS_PER_SIDE_LIMIT)
  return resolveLiveHead(uniqBy([root, ...active], '_id')).title ?? null
}
