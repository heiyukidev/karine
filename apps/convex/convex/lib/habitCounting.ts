import { filter, isEmpty, map, some, uniqBy } from 'lodash'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { habitHistoryStartMs } from './habitLedger'
import { loadSeries, type SeriesContext } from './series'
import type { ConvexTaskDoc } from './taskDoc'
import { getDocById } from './getDocById'

/**
 * Counting a Task's Completes on its Habit links (back ADR-0023).
 *
 * One Complete is keyed by the Series identity, the row the Complete stamped, and its instant. `countComplete`
 * writes one Habit check per (Habit, Complete, instant) and nothing when that check exists, reversed or not;
 * `reverseComplete` reverses every open check that Complete wrote. Both are idempotent, so the live Complete,
 * the backfill when a link starts counting, and Uncomplete share the same rules.
 */
export type HabitComplete = {
  /** The Series identity (the root Task) that owns the Habit links. */
  taskId: Id<'tasks'>
  /** The row this Complete stamped. */
  completeId: Id<'tasks'>
  at: number
}

const LINKS_PER_TASK_LIMIT = 200

const linksOfTask = async (ctx: MutationCtx, taskId: Id<'tasks'>) =>
  await ctx.db
    .query('habitLinks')
    .withIndex('by_taskId_and_habitId', (q) => q.eq('taskId', taskId))
    .take(LINKS_PER_TASK_LIMIT)

/** Room for every Series slot one Complete batch stamps with the same instant, which share the Habit's checks there. */
const CHECKS_PER_INSTANT_LIMIT = 1000

/** A check from this Complete at this instant on the Habit, reversed or not. */
const alreadyCounted = async (ctx: MutationCtx, habitId: Id<'habits'>, complete: HabitComplete) => {
  const atInstant = await ctx.db
    .query('habitChecks')
    .withIndex('by_habitId_and_at', (q) => q.eq('habitId', habitId).eq('at', complete.at))
    .take(CHECKS_PER_INSTANT_LIMIT)
  return some(
    atInstant,
    ({ source }) =>
      source.kind === 'taskComplete' && source.taskId === complete.taskId && source.completeId === complete.completeId,
  )
}

const countOnHabit = async (ctx: MutationCtx, habit: Doc<'habits'>, complete: HabitComplete): Promise<void> => {
  if (await alreadyCounted(ctx, habit._id, complete)) return
  await ctx.db.insert('habitChecks', {
    habitId: habit._id,
    at: complete.at,
    source: { kind: 'taskComplete', taskId: complete.taskId, completeId: complete.completeId },
  })
}

/** The Habit takes this check: it is active and the instant sits inside the periods its history shows. */
const takesCheck = (habit: Doc<'habits'>, at: number, nowMs: number) =>
  habit.phase === 'active' && at >= habitHistoryStartMs(habit, nowMs) && at <= nowMs

/**
 * Count one Complete on these Habit links: each counting link to an active Habit gets one check at the
 * Complete instant, unless that Complete already wrote one there. A Complete before the Habit history is ignored.
 */
export const countComplete = async (
  ctx: MutationCtx,
  links: Doc<'habitLinks'>[],
  complete: HabitComplete,
  nowMs: number,
): Promise<void> => {
  for (const link of uniqBy(links, 'habitId')) {
    if (!link.counting || link.taskId !== complete.taskId) continue
    const habit = await ctx.db.get(link.habitId)
    if (!habit || !takesCheck(habit, complete.at, nowMs)) continue
    await countOnHabit(ctx, habit, complete)
  }
}

/**
 * Reverse every open check this Complete wrote, on any Habit, whatever its phase or link: Uncomplete still finds
 * the Complete after unlink or counting off. Reversed checks stay in the history.
 */
export const reverseComplete = async (
  ctx: MutationCtx,
  complete: Pick<HabitComplete, 'taskId' | 'completeId'>,
  nowMs: number,
): Promise<void> => {
  const open = await ctx.db
    .query('habitChecks')
    .withIndex('by_source_taskId_and_source_completeId_and_reversedAt', (q) =>
      q.eq('source.taskId', complete.taskId).eq('source.completeId', complete.completeId).eq('reversedAt', undefined),
    )
    .take(LINKS_PER_TASK_LIMIT)
  for (const check of open) await ctx.db.patch(check._id, { reversedAt: nowMs })
}

const completeOf = (taskId: Id<'tasks'>, row: ConvexTaskDoc): HabitComplete | null =>
  row.status === 'completed' && row.completedAt !== undefined && row.completedAt !== null
    ? { taskId, completeId: row._id as Id<'tasks'>, at: row.completedAt }
    : null

/**
 * Turning a link's counting on counts the Task's Completes inside the Habit history, once per Complete instant.
 * The Habit loads once and Completes outside its history are dropped before any read, so a long Series stays
 * inside one mutation's read limits.
 */
export const backfillLink = async (ctx: MutationCtx, link: Doc<'habitLinks'>): Promise<void> => {
  if (!link.counting) return
  const habit = await ctx.db.get(link.habitId)
  if (!habit) return
  const series = await loadSeries(ctx, link.taskId)
  if (!series) return
  const nowMs = Date.now()
  for (const row of series.members) {
    const complete = completeOf(link.taskId, row)
    if (complete && takesCheck(habit, complete.at, nowMs)) await countOnHabit(ctx, habit, complete)
  }
}

export type CompleteCountingWatch = {
  seriesId: Id<'tasks'>
  writeTaskId: Id<'tasks'>
  completedBefore: Set<string>
}

const completedIds = (members: ConvexTaskDoc[]): Set<string> =>
  new Set(
    map(
      filter(members, (member) => member.status === 'completed'),
      '_id',
    ),
  )

/** Snapshot taken before a Complete so `countCompleteWrite` can find the rows that Complete stamped. */
export const watchComplete = (series: SeriesContext): CompleteCountingWatch => ({
  seriesId: series.rootTaskId as Id<'tasks'>,
  writeTaskId: series.writeTask._id as Id<'tasks'>,
  completedBefore: completedIds(series.members),
})

/** After a Complete write: count each row it stamped on the Series' Habit links. */
export const countCompleteWrite = async (ctx: MutationCtx, watch: CompleteCountingWatch): Promise<void> => {
  const links = await linksOfTask(ctx, watch.seriesId)
  if (!some(links, 'counting')) return
  const series = await loadSeries(ctx, watch.writeTaskId)
  const nowMs = Date.now()
  for (const row of series?.members ?? []) {
    if (watch.completedBefore.has(row._id)) continue
    const complete = completeOf(watch.seriesId, row)
    if (complete) await countComplete(ctx, links, complete, nowMs)
  }
}

export type UncompleteCountingWatch = { seriesId: Id<'tasks'>; completedRows: ConvexTaskDoc[] }

/** Snapshot taken before an Uncomplete: the completed rows that this request names. */
export const watchUncomplete = (series: SeriesContext, named: ConvexTaskDoc[]): UncompleteCountingWatch => ({
  seriesId: series.rootTaskId as Id<'tasks'>,
  completedRows: filter(uniqBy(named, '_id'), (row) => row.status === 'completed'),
})

/** After an Uncomplete write: reverse the checks of each named Complete that is no longer stamped. */
export const countUncompleteWrite = async (ctx: MutationCtx, watch: UncompleteCountingWatch): Promise<void> => {
  if (isEmpty(watch.completedRows)) return
  const nowMs = Date.now()
  for (const row of watch.completedRows) {
    const now = await getDocById(ctx, 'tasks', row._id).catch(() => null)
    if (now?.status === 'completed' && now.completedAt === row.completedAt) continue
    await reverseComplete(ctx, { taskId: watch.seriesId, completeId: row._id as Id<'tasks'> }, nowMs)
  }
}
