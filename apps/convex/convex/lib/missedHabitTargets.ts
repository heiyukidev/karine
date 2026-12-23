import { ConvexError } from 'convex/values'
import { compact, filter, map, sortBy } from 'lodash'
import { lastFinishedPeriodCount, periodCount } from '@karine/task-logic/habit'
import {
  MISSED_HABIT_TARGET_DECISION,
  lowerHabitTargetRefusal,
  type MissedHabitTargetDecision,
} from '@karine/types/catch-up'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { editHabit, isOrgMember, loadOwnedHabit, snapshotOf, transitionHabit } from './habitLedger'

/** One Missed Habit targets card: the Habit and its last finished calendar period, short of the target. */
export type MissedHabitTargetCard = {
  _id: Id<'habits'>
  title: string
  rrule: string
  timezone: string
  /** Unreversed Habit checks in the period. */
  count: number
  /** The Habit's current target; closed periods store none. */
  target: number
  periodStartMs: number
  periodEndMs: number
}

export type MissedHabitTargetCards = { cards: MissedHabitTargetCard[]; total: number }

const MISSED_HABIT_LIMIT = 500

/** Enough to tell a shortfall: the count is only compared with the target. */
const PERIOD_CHECK_LIMIT = 300

/**
 * The card for one Habit, or undefined when it met its target in its last finished calendar
 * period, in its own timezone. An Ended or archived Habit never has one, nor does a Habit
 * created after that period started: it was not there for the whole period.
 */
export const missedHabitTargetCard = (
  habit: Doc<'habits'>,
  checks: Doc<'habitChecks'>[],
  nowMs: number,
): MissedHabitTargetCard | undefined => {
  if (habit.phase !== 'active') return undefined
  const period = lastFinishedPeriodCount(snapshotOf(habit, checks), nowMs, habit.timezone)
  if (habit._creationTime > period.startMs) return undefined
  if (period.count >= period.target) return undefined
  return {
    _id: habit._id,
    title: habit.title,
    rrule: habit.rrule,
    timezone: habit.timezone,
    count: period.count,
    target: period.target,
    periodStartMs: period.startMs,
    periodEndMs: period.endMs,
  }
}

const lastFinishedPeriodChecks = async (ctx: QueryCtx, habit: Doc<'habits'>, nowMs: number) => {
  const current = periodCount(snapshotOf(habit, []), nowMs, habit.timezone)
  const last = periodCount(snapshotOf(habit, []), current.startMs - 1, habit.timezone)
  return await ctx.db
    .query('habitChecks')
    .withIndex('by_habitId_and_at', (q) => q.eq('habitId', habit._id).gte('at', last.startMs).lte('at', last.endMs))
    .take(PERIOD_CHECK_LIMIT)
}

/** Missed Habit targets: the viewer's active Habits in the org that fell short last period, oldest first. */
export const loadMissedHabitTargetCards = async (
  ctx: QueryCtx,
  params: { user: Doc<'users'>; orgId: string; nowMs: number },
): Promise<MissedHabitTargetCards> => {
  if (!(await isOrgMember(ctx, params.user._id, params.orgId as Id<'orgs'>))) return { cards: [], total: 0 }
  const habits = await ctx.db
    .query('habits')
    .withIndex('by_ownerId_and_orgId', (q) => q.eq('ownerId', params.user._id).eq('orgId', params.orgId as Id<'orgs'>))
    .take(MISSED_HABIT_LIMIT)
  const active = sortBy(
    filter(habits, (habit) => habit.phase === 'active'),
    [(habit) => habit._creationTime, (habit) => String(habit._id)],
  )
  const cards = compact(
    await Promise.all(
      map(active, async (habit) =>
        missedHabitTargetCard(habit, await lastFinishedPeriodChecks(ctx, habit, params.nowMs), params.nowMs),
      ),
    ),
  )
  return { cards, total: cards.length }
}

export type MissedHabitTargetDecisionResult = {
  ok: true
  habitId: Id<'habits'>
  decision: MissedHabitTargetDecision
  target?: number
}

/**
 * A Missed Habit targets decision through the existing Habit writes: `keep` writes nothing,
 * `lowerTarget` is the Habit edit (a whole number below the target), `end` is Pause.
 */
export const applyMissedHabitTargetDecision = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: { orgId: string; habitId: Id<'habits'>; decision: MissedHabitTargetDecision; target?: number },
): Promise<MissedHabitTargetDecisionResult> => {
  const habit = await loadOwnedHabit(ctx, user, args.habitId)
  if (String(habit.orgId) !== args.orgId) throw new ConvexError('Habit not found')
  if (habit.phase !== 'active') throw new ConvexError('This Habit is Ended or archived')
  const base = { ok: true as const, habitId: habit._id, decision: args.decision }
  if (args.decision === MISSED_HABIT_TARGET_DECISION.keep) return base
  if (args.decision === MISSED_HABIT_TARGET_DECISION.end) {
    await transitionHabit(ctx, user, habit._id, 'end')
    return base
  }
  if (args.target === undefined) throw new ConvexError('Lower target needs a target')
  const refusal = lowerHabitTargetRefusal(habit.target, args.target)
  if (refusal !== undefined) throw new ConvexError(refusal)
  await editHabit(ctx, user, { habitId: habit._id, target: args.target })
  return { ...base, target: args.target }
}
