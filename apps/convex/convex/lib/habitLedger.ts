import { ConvexError } from 'convex/values'
import { filter, find, includes, isEmpty, last, map, range, toUpper } from 'lodash'
import { IANAZone } from 'luxon'
import { parseRule } from '@karine/recurrence'
import {
  addCheckToPeriod,
  markDone,
  periodCount,
  undoCheck,
  type CalendarPeriodFreq,
  type CalendarPeriodRule,
  type HabitCheck,
  type HabitCheckResult,
  type HabitPhase,
  type HabitSnapshot,
} from '@karine/task-logic/habit'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { getUserTeamIds } from './auth'

export type HabitLedgerRow = {
  _id: Id<'habits'>
  title: string
  rrule: string
  timezone: string
  phase: HabitPhase
  target: number
  count: number
  periodStartMs: number
  periodEndMs: number
  /** The current period and the ones before it, newest first. */
  recentPeriods: Array<{ startMs: number; count: number }>
}

export type HabitHistoryCheck = Pick<Doc<'habitChecks'>, '_id' | 'at' | 'source' | 'reversedAt'>

export type HabitHistoryPeriod = {
  startMs: number
  endMs: number
  count: number
  checks: HabitHistoryCheck[]
}

export type HabitFields = {
  title: string
  rrule: string
  target: number
  timezone: string
}

export type HabitLifecycleVerb = 'end' | 'resume' | 'archive' | 'restore'

const PHASE_TRANSITIONS: Record<HabitLifecycleVerb, { from: HabitPhase[]; to: HabitPhase }> = {
  end: { from: ['active'], to: 'ended' },
  resume: { from: ['ended'], to: 'active' },
  archive: { from: ['active', 'ended'], to: 'archived' },
  restore: { from: ['archived'], to: 'active' },
}

export const HABIT_PERIOD_FREQS: CalendarPeriodFreq[] = ['daily', 'weekly', 'monthly', 'yearly']

/** A calendar period as the Habit's canonical `FREQ=…;INTERVAL=n`. */
export const habitPeriodRrule = (rule: CalendarPeriodRule): string =>
  `FREQ=${toUpper(rule.freq)};INTERVAL=${rule.interval}`

const HABIT_LEDGER_LIMIT = 500

const HABIT_HISTORY_PERIODS = 6

const HABIT_HISTORY_CHECK_LIMIT = 200

const HABIT_FIRE_CHECK_LIMIT = 300

const PENDING_CHECK_ID = 'pending'

const parsePeriodRule = (rrule: string): CalendarPeriodRule => {
  const rule = parseRule(rrule)
  if (!rule || !includes(HABIT_PERIOD_FREQS, rule.freq)) throw new ConvexError('habit_rrule_not_a_period')
  const pinned = rule.byDay ?? rule.byMonth ?? rule.byMonthDay ?? rule.count ?? rule.until
  if (pinned !== undefined) throw new ConvexError('habit_rrule_not_a_period')
  return { freq: rule.freq as CalendarPeriodFreq, interval: rule.interval }
}

const canonicalRrule = (rrule: string): string => {
  return habitPeriodRrule(parsePeriodRule(rrule))
}

const parseTarget = (target: number): number => {
  if (!Number.isInteger(target) || target < 1) throw new ConvexError('habit_target_not_positive')
  return target
}

const parseTitle = (title: string): string => {
  const trimmed = title.trim()
  if (isEmpty(trimmed)) throw new ConvexError('habit_title_empty')
  return trimmed
}

const parseTimezone = (timezone: string): string => {
  if (!IANAZone.isValidZone(timezone)) throw new ConvexError('habit_timezone_invalid')
  return timezone
}

export const isOrgMember = async (ctx: QueryCtx | MutationCtx, userId: Id<'users'>, orgId: Id<'orgs'>) =>
  !isEmpty(await getUserTeamIds(ctx, userId, orgId))

const assertOrgMember = async (ctx: QueryCtx | MutationCtx, user: Doc<'users'>, orgId: Id<'orgs'>) => {
  if (!(await isOrgMember(ctx, user._id, orgId))) throw new Error('Access denied')
}

export const loadOwnedHabit = async (ctx: QueryCtx | MutationCtx, user: Doc<'users'>, habitId: Id<'habits'>) => {
  const habit = await ctx.db.get(habitId)
  if (!habit) throw new Error('Habit not found')
  if (habit.ownerId !== user._id) throw new Error('Access denied')
  await assertOrgMember(ctx, user, habit.orgId)
  return habit
}

const toCheck = (row: Doc<'habitChecks'>): HabitCheck => ({
  id: row._id,
  at: row.at,
  counts: row.reversedAt === undefined,
  source: row.source,
})

export const snapshotOf = (habit: Doc<'habits'>, rows: Doc<'habitChecks'>[]): HabitSnapshot => ({
  phase: habit.phase,
  period: parsePeriodRule(habit.rrule),
  target: habit.target,
  checks: map(rows, toCheck),
})

const currentPeriodChecks = (ctx: QueryCtx | MutationCtx, habit: Doc<'habits'>, nowMs: number) => {
  const bounds = periodCount(snapshotOf(habit, []), nowMs, habit.timezone)
  return ctx.db
    .query('habitChecks')
    .withIndex('by_habitId_and_at', (q) => q.eq('habitId', habit._id).gte('at', bounds.startMs).lte('at', bounds.endMs))
}

/** The Habit with the checks of its period holding `atMs`, capped: the fire decision only asks whether the count reached the target. */
export const habitSnapshotAt = async (
  ctx: QueryCtx | MutationCtx,
  habit: Doc<'habits'>,
  atMs: number,
): Promise<HabitSnapshot> => snapshotOf(habit, await currentPeriodChecks(ctx, habit, atMs).take(HABIT_FIRE_CHECK_LIMIT))

const accepted = (result: HabitCheckResult): HabitSnapshot => {
  if (!result.ok) throw new ConvexError(result.reason)
  return result.snapshot
}

const insertCheck = async (
  ctx: MutationCtx,
  habit: Doc<'habits'>,
  result: HabitCheckResult,
  source: Doc<'habitChecks'>['source'],
): Promise<Id<'habitChecks'>> => {
  const check = last(accepted(result).checks)
  if (!check) throw new Error('Habit check missing')
  return await ctx.db.insert('habitChecks', { habitId: habit._id, at: check.at, source })
}

const historyWindow = (habit: Doc<'habits'>, nowMs: number) => {
  const empty = snapshotOf(habit, [])
  const current = periodCount(empty, nowMs, habit.timezone)
  let cursor = current.startMs - 1
  const earlier = map(range(1, HABIT_HISTORY_PERIODS), () => {
    const period = periodCount(empty, cursor, habit.timezone)
    cursor = period.startMs - 1
    return period
  })
  return { periods: [current, ...earlier], startMs: cursor + 1, endMs: current.endMs }
}

/** Start of the oldest period the Habit history shows. */
export const habitHistoryStartMs = (habit: Doc<'habits'>, nowMs: number): number => historyWindow(habit, nowMs).startMs

const historyPeriods = async (ctx: QueryCtx, habit: Doc<'habits'>, nowMs: number) => {
  const { periods, startMs, endMs } = historyWindow(habit, nowMs)
  const rows = await ctx.db
    .query('habitChecks')
    .withIndex('by_habitId_and_at', (q) => q.eq('habitId', habit._id).gte('at', startMs).lte('at', endMs))
    .order('desc')
    .take(HABIT_HISTORY_CHECK_LIMIT)
  return map(periods, (period) => {
    const inPeriod = filter(rows, (row) => row.at >= period.startMs && row.at <= period.endMs)
    return {
      startMs: period.startMs,
      endMs: period.endMs,
      count: periodCount(snapshotOf(habit, inPeriod), period.startMs, habit.timezone).count,
      rows: inPeriod,
    }
  })
}

export const listHabitHistory = async (
  ctx: QueryCtx,
  user: Doc<'users'>,
  habitId: Id<'habits'>,
  nowMs: number,
): Promise<HabitHistoryPeriod[]> => {
  const habit = await loadOwnedHabit(ctx, user, habitId)
  return map(await historyPeriods(ctx, habit, nowMs), ({ rows, ...period }) => ({
    ...period,
    checks: map(rows, (row) => ({
      _id: row._id,
      at: row.at,
      source: row.source,
      ...(row.reversedAt !== undefined ? { reversedAt: row.reversedAt } : {}),
    })),
  }))
}

export const listHabitLedger = async (
  ctx: QueryCtx,
  user: Doc<'users'>,
  orgId: Id<'orgs'>,
  nowMs: number,
): Promise<HabitLedgerRow[]> => {
  if (isEmpty(await getUserTeamIds(ctx, user._id, orgId))) return []
  const habits = await ctx.db
    .query('habits')
    .withIndex('by_ownerId_and_orgId', (q) => q.eq('ownerId', user._id).eq('orgId', orgId))
    .take(HABIT_LEDGER_LIMIT)
  return await Promise.all(
    map(habits, async (habit) => {
      const periods = await historyPeriods(ctx, habit, nowMs)
      const current = periods[0]!
      return {
        _id: habit._id,
        title: habit.title,
        rrule: habit.rrule,
        timezone: habit.timezone,
        phase: habit.phase,
        target: habit.target,
        count: current.count,
        periodStartMs: current.startMs,
        periodEndMs: current.endMs,
        recentPeriods: map(periods, ({ startMs, count }) => ({ startMs, count })),
      }
    }),
  )
}

export const createHabit = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: HabitFields & { orgId: Id<'orgs'> },
): Promise<Id<'habits'>> => {
  await assertOrgMember(ctx, user, args.orgId)
  return await ctx.db.insert('habits', {
    ownerId: user._id,
    orgId: args.orgId,
    title: parseTitle(args.title),
    rrule: canonicalRrule(args.rrule),
    target: parseTarget(args.target),
    timezone: parseTimezone(args.timezone),
    phase: 'active',
  })
}

export const editHabit = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: Partial<HabitFields> & { habitId: Id<'habits'> },
): Promise<void> => {
  const habit = await loadOwnedHabit(ctx, user, args.habitId)
  await ctx.db.patch(habit._id, {
    ...(args.title !== undefined ? { title: parseTitle(args.title) } : {}),
    ...(args.rrule !== undefined ? { rrule: canonicalRrule(args.rrule) } : {}),
    ...(args.target !== undefined ? { target: parseTarget(args.target) } : {}),
    ...(args.timezone !== undefined ? { timezone: parseTimezone(args.timezone) } : {}),
  })
}

export const transitionHabit = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  habitId: Id<'habits'>,
  verb: HabitLifecycleVerb,
): Promise<void> => {
  const habit = await loadOwnedHabit(ctx, user, habitId)
  const transition = PHASE_TRANSITIONS[verb]
  if (habit.phase === transition.to) return
  if (!includes(transition.from, habit.phase)) throw new ConvexError('habit_phase_transition_refused')
  await ctx.db.patch(habit._id, { phase: transition.to })
}

export const markHabitDone = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  habitId: Id<'habits'>,
  nowMs: number,
): Promise<Id<'habitChecks'>> => {
  const habit = await loadOwnedHabit(ctx, user, habitId)
  const result = markDone(snapshotOf(habit, []), nowMs, habit.timezone, PENDING_CHECK_ID)
  return await insertCheck(ctx, habit, result, { kind: 'done' })
}

export const addHabitCheckToPeriod = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: { habitId: Id<'habits'>; periodStartMs: number },
  nowMs: number,
): Promise<Id<'habitChecks'>> => {
  const habit = await loadOwnedHabit(ctx, user, args.habitId)
  const result = addCheckToPeriod(snapshotOf(habit, []), args.periodStartMs, nowMs, habit.timezone, PENDING_CHECK_ID)
  return await insertCheck(ctx, habit, result, { kind: 'addToPeriod' })
}

const undoCandidates = async (
  ctx: MutationCtx,
  habit: Doc<'habits'>,
  checkId: Id<'habitChecks'> | undefined,
  nowMs: number,
): Promise<Doc<'habitChecks'>[]> => {
  if (checkId === undefined) return await currentPeriodChecks(ctx, habit, nowMs).collect()
  const row = await ctx.db.get(checkId)
  return row && row.habitId === habit._id ? [row] : []
}

export const undoHabitCheck = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: { habitId: Id<'habits'>; checkId?: Id<'habitChecks'> },
  nowMs: number,
): Promise<Id<'habitChecks'>> => {
  const habit = await loadOwnedHabit(ctx, user, args.habitId)
  const before = snapshotOf(habit, await undoCandidates(ctx, habit, args.checkId, nowMs))
  const after = accepted(undoCheck(before, nowMs, habit.timezone, args.checkId))
  const reversed = find(after.checks, (check, index) => !check.counts && before.checks[index]?.counts === true)
  if (!reversed) throw new Error('Habit check missing')
  const reversedId = reversed.id as Id<'habitChecks'>
  await ctx.db.patch(reversedId, { reversedAt: nowMs })
  return reversedId
}
