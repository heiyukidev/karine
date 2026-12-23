import { filter, forEach, get, includes, isEmpty, map, sum, take, toUpper, uniq, values } from 'lodash'
import { v } from 'convex/values'
import { parseRule } from '@karine/recurrence'
import { SERIES_KIND, seriesState } from '@karine/types/series'
import {
  peelSeries,
  type SeriesFreq,
  type SeriesPeelInput,
  type SeriesPhase,
  type SeriesStayReason,
} from '@karine/task-logic/series-peel'
import { internalAction, internalMutation, internalQuery } from '../_generated/server'
import type { ActionCtx, MutationCtx, QueryCtx } from '../_generated/server'
import type { Doc, Id } from '../_generated/dataModel'
import { internal } from '../_generated/api'
import { getNextOccurrenceTime, normalizeRecurrence } from '../lib/recurrence'
import { resolveLiveHead, resolveTrackingForSeries } from '../lib/seriesHead'
import { getSeriesTasks } from '../lib/seriesTasks'
import { resolveCurrentOpenSlot, resolveScheduleAnchorDueTime } from '../lib/slotTimeline'
import { fromConvexTask, type ConvexTaskDoc } from '../lib/taskDoc'

// Full task docs: 100 keeps a scan page far under the 8 MiB read limit even with long descriptions.
const SCAN_PAGE_SIZE = 100
const CHECK_PAGE_SIZE = 50
const PROBLEM_SAMPLE_LIMIT = 50
const FAILURE_SAMPLE_LIMIT = 50

export type MigrationStayReason = SeriesStayReason | 'not_a_series' | 'orphaned'

export type RootOutcome =
  | { kind: 'peel'; phase: 'active' | 'ended' }
  | { kind: 'already_peeled' }
  | { kind: 'stay'; reason: MigrationStayReason }

export type RootFailure = { rootTaskId: string; error: string }

export type SeriesToHabitTally = {
  roots: number
  peel: { total: number; active: number; ended: number }
  alreadyPeeled: number
  stay: Record<MigrationStayReason, number>
  /** Roots whose own transaction threw (read limits, a malformed root id); the run goes on past them. */
  failed: { total: number; sample: RootFailure[] }
}

export type CheckProblem =
  | 'head_has_recurrence'
  | 'head_has_tracking'
  | 'habit_missing'
  | 'habit_fields'
  | 'habit_phase'
  | 'link_missing'
  | 'link_counting'
  | 'reminder_on_root'
  | 'link_on_root'

export type SeriesToHabitCheck = {
  peeledHabits: number
  headsDeleted: number
  stillEligible: SeriesToHabitTally['peel']
  stillEligibleFailed: SeriesToHabitTally['failed']
  problems: Record<CheckProblem, number>
  problemSample: Array<{ rootTaskId: string; headTaskId: string; problem: CheckProblem }>
  ok: boolean
}

const PERIOD_FREQS: SeriesFreq[] = ['daily', 'weekly', 'monthly', 'yearly']

const emptyTally = (): SeriesToHabitTally => ({
  roots: 0,
  peel: { total: 0, active: 0, ended: 0 },
  alreadyPeeled: 0,
  stay: {
    archived: 0,
    google_linked: 0,
    capped: 0,
    subdaily: 0,
    no_open_slot: 0,
    rrule_not_intact: 0,
    not_a_series: 0,
    orphaned: 0,
  },
  failed: { total: 0, sample: [] },
})

const addOutcome = (tally: SeriesToHabitTally, outcome: RootOutcome) => {
  if (outcome.kind === 'peel') {
    tally.peel.total += 1
    tally.peel[outcome.phase] += 1
  } else if (outcome.kind === 'already_peeled') {
    tally.alreadyPeeled += 1
  } else {
    tally.stay[outcome.reason] += 1
  }
}

/** Runs each root through its own call, so one root that throws is tallied as failed instead of aborting the run. */
export const tallyRoots = async (
  rootIds: string[],
  perRoot: (rootTaskId: string) => Promise<RootOutcome>,
): Promise<SeriesToHabitTally> => {
  const tally = emptyTally()
  for (const rootTaskId of rootIds) {
    tally.roots += 1
    try {
      addOutcome(tally, await perRoot(rootTaskId))
    } catch (error) {
      tally.failed.total += 1
      if (tally.failed.sample.length < FAILURE_SAMPLE_LIMIT) {
        tally.failed.sample.push({ rootTaskId, error: error instanceof Error ? error.message : String(error) })
      }
    }
  }
  return tally
}

export type ScanTable = 'tasks' | 'seriesPeels'

type ScanPage = { rootIds: string[]; continueCursor: string; isDone: boolean }

const rootIdOf = (row: ConvexTaskDoc | Doc<'seriesPeels'>): string | null => {
  if ('rootTaskId' in row) return row.rootTaskId
  return row.recurrence ? String(row.recurrence.rootTaskId ?? row._id) : null
}

const periodFreqOf = (freq: string): SeriesFreq => (includes(PERIOD_FREQS, freq) ? (freq as SeriesFreq) : 'subdaily')

const findPeelMarker = async (ctx: QueryCtx | MutationCtx, rootTaskId: string) =>
  await ctx.db
    .query('seriesPeels')
    .withIndex('by_rootTaskId', (q) => q.eq('rootTaskId', rootTaskId))
    .unique()

const findDoc = async <T>(ctx: QueryCtx | MutationCtx, id: string): Promise<T | null> => {
  try {
    return (await ctx.db.get(id as never)) as T | null
  } catch {
    return null
  }
}

const hasOpenSlot = (head: ConvexTaskDoc, members: ConvexTaskDoc[], nowMs: number): boolean => {
  const tracking = resolveTrackingForSeries(head, members) ?? { trackingIntervals: [] }
  if (resolveCurrentOpenSlot({ headTask: head, seriesTasks: members, habit: tracking, nowMs })) return true
  const recurrence = normalizeRecurrence(head.recurrence)
  const anchor = resolveScheduleAnchorDueTime(head, members)
  if (!recurrence || typeof anchor !== 'number') return false
  return (
    getNextOccurrenceTime({ dueTime: anchor, recurrence, afterTime: nowMs, completedDueTimes: new Set() }) !== undefined
  )
}

type SeriesReading =
  | { kind: 'already_peeled' }
  | { kind: 'stay'; reason: 'not_a_series' | 'orphaned' }
  | { kind: 'series'; input: SeriesPeelInput; head: ConvexTaskDoc; orgId: string }

/**
 * Reads one Series root into the pure peel input. The peel marker is read first because a peeled
 * head no longer carries Recurrence. The live head is chosen among active members only.
 */
export const readSeries = async (
  ctx: QueryCtx | MutationCtx,
  rootTaskId: string,
  nowMs: number,
): Promise<SeriesReading> => {
  if (await findPeelMarker(ctx, rootTaskId)) return { kind: 'already_peeled' }
  const members = (await getSeriesTasks(ctx, rootTaskId)) as ConvexTaskDoc[]
  if (isEmpty(members)) return { kind: 'stay', reason: 'not_a_series' }
  const live = filter(members, (member) => member.status === 'active')
  const head = resolveLiveHead(isEmpty(live) ? members : live)
  const recurrence = normalizeRecurrence(head.recurrence)
  const state = seriesState(fromConvexTask(head))
  if (!recurrence?.rrule || state.kind === SERIES_KIND.none) return { kind: 'stay', reason: 'not_a_series' }

  const team = await findDoc<Doc<'teams'>>(ctx, head.teamId)
  const owner = await findDoc<Doc<'users'>>(ctx, head.ownerId)
  if (!team?.orgId || !owner) return { kind: 'stay', reason: 'orphaned' }

  const rule = parseRule(recurrence.rrule)
  const rruleIntact = rule !== null
  const phase: SeriesPhase = isEmpty(live)
    ? 'archived'
    : includes([SERIES_KIND.karinePaused, SERIES_KIND.googleOff], state.kind)
      ? 'paused'
      : 'active'

  return {
    kind: 'series',
    head,
    orgId: team.orgId,
    input: {
      rootId: rootTaskId,
      phase,
      googleLinked: !!head.googleEvent?.eventId || includes([SERIES_KIND.googleOn, SERIES_KIND.googleOff], state.kind),
      capped:
        typeof recurrence.endAt === 'number' || get(rule, 'until') !== undefined || get(rule, 'count') !== undefined,
      freq: rule ? periodFreqOf(rule.freq) : 'daily',
      interval: rule?.interval ?? 1,
      hasOpenSlot: rruleIntact && phase === 'active' && hasOpenSlot(head, members, nowMs),
      rruleIntact,
      alreadyPeeled: false,
      headTaskId: String(head._id),
    },
  }
}

const readOutcome = async (ctx: QueryCtx | MutationCtx, rootTaskId: string, nowMs: number) => {
  const reading = await readSeries(ctx, rootTaskId, nowMs)
  if (reading.kind !== 'series') return { reading, result: reading }
  return { reading, result: peelSeries(reading.input) }
}

const toOutcome = (result: Awaited<ReturnType<typeof readOutcome>>['result']): RootOutcome => {
  if (result.kind === 'stay') return { kind: 'stay', reason: result.reason }
  if (result.kind === 'already_peeled') return { kind: 'already_peeled' }
  return { kind: 'peel', phase: result.habit.phase }
}

export const scanSeriesRoots = async (
  ctx: QueryCtx,
  args: { table: ScanTable; cursor: string | null },
): Promise<ScanPage> => {
  const page = await ctx.db.query(args.table).paginate({ numItems: SCAN_PAGE_SIZE, cursor: args.cursor })
  return {
    rootIds: uniq(filter(map(page.page, rootIdOf), (rootId): rootId is string => rootId !== null)),
    continueCursor: page.continueCursor,
    isDone: page.isDone,
  }
}

export const classifySeriesRoot = async (
  ctx: QueryCtx,
  args: { rootTaskId: string; nowMs: number },
): Promise<RootOutcome> => toOutcome((await readOutcome(ctx, args.rootTaskId, args.nowMs)).result)

/**
 * Task Reminders and Habit links key a Series on its root. Once the head stops carrying Recurrence it is
 * its own identity, so rows left on the root would never be found from the head again.
 */
const moveSeriesIdentity = async (ctx: MutationCtx, rootTaskId: string, headTaskId: Id<'tasks'>) => {
  if (rootTaskId === headTaskId) return
  const reminders = await ctx.db
    .query('reminders')
    .withIndex('by_owner_taskId', (q) => q.eq('owner.taskId', rootTaskId as Id<'tasks'>))
    .collect()
  for (const reminder of reminders) await ctx.db.patch(reminder._id, { owner: { kind: 'task', taskId: headTaskId } })
  const links = await ctx.db
    .query('habitLinks')
    .withIndex('by_taskId_and_habitId', (q) => q.eq('taskId', rootTaskId as Id<'tasks'>))
    .collect()
  for (const link of links) await ctx.db.patch(link._id, { taskId: headTaskId })
}

/** Peels one root in its own transaction; re-reads it so a repeat run finds nothing to do. */
export const peelSeriesRoot = async (
  ctx: MutationCtx,
  args: { rootTaskId: string; nowMs: number },
): Promise<RootOutcome> => {
  const { rootTaskId } = args
  const { reading, result } = await readOutcome(ctx, rootTaskId, args.nowMs)
  if (result.kind === 'peel' && reading.kind === 'series') {
    const head = reading.head
    const headTaskId = head._id as Id<'tasks'>
    const habitId = await ctx.db.insert('habits', {
      ownerId: head.ownerId as Id<'users'>,
      orgId: reading.orgId as Id<'orgs'>,
      title: head.title ?? '',
      rrule: `FREQ=${toUpper(result.habit.period.freq)};INTERVAL=${result.habit.period.interval}`,
      target: result.habit.target,
      timezone: normalizeRecurrence(head.recurrence)?.timezone ?? 'UTC',
      phase: result.habit.phase,
    })
    await ctx.db.insert('habitLinks', {
      ownerId: head.ownerId as Id<'users'>,
      habitId,
      taskId: headTaskId,
      counting: result.link.counting,
    })
    await ctx.db.patch(headTaskId, {
      recurrence: undefined,
      tracking: undefined,
      habit: undefined,
      updatedAt: Date.now(),
    })
    await moveSeriesIdentity(ctx, rootTaskId, headTaskId)
    await ctx.db.insert('seriesPeels', {
      rootTaskId,
      headTaskId,
      habitId,
      seriesPhase: reading.input.phase === 'paused' ? 'paused' : 'active',
    })
  }
  return toOutcome(result)
}

const CANONICAL_HABIT_RRULE = /^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY);INTERVAL=[1-9]\d*$/

const habitPhaseFor = (seriesPhase: Doc<'seriesPeels'>['seriesPhase']) =>
  seriesPhase === 'paused' ? 'ended' : 'active'

export const checkSeriesPeels = async (
  ctx: QueryCtx,
  args: { cursor: string | null },
): Promise<{
  peeled: number
  headsDeleted: number
  problems: Array<{ rootTaskId: string; headTaskId: string; problem: CheckProblem }>
  continueCursor: string
  isDone: boolean
}> => {
  const page = await ctx.db.query('seriesPeels').paginate({ numItems: CHECK_PAGE_SIZE, cursor: args.cursor })
  const problems: Array<{ rootTaskId: string; headTaskId: string; problem: CheckProblem }> = []
  let headsDeleted = 0
  for (const row of page.page) {
    const flag = (problem: CheckProblem) =>
      problems.push({ rootTaskId: row.rootTaskId, headTaskId: String(row.headTaskId), problem })
    const head = (await ctx.db.get(row.headTaskId)) as ConvexTaskDoc | null
    if (!head) headsDeleted += 1
    if (head?.recurrence) flag('head_has_recurrence')
    if (head?.tracking || get(head, 'habit')) flag('head_has_tracking')
    const habit = await ctx.db.get(row.habitId)
    if (!habit) flag('habit_missing')
    if (
      habit &&
      (habit.target !== 1 ||
        !CANONICAL_HABIT_RRULE.test(habit.rrule) ||
        (head && (habit.ownerId !== head.ownerId || habit.title !== (head.title ?? ''))))
    ) {
      flag('habit_fields')
    }
    if (habit && habit.phase !== habitPhaseFor(row.seriesPhase)) flag('habit_phase')
    const link = await ctx.db
      .query('habitLinks')
      .withIndex('by_taskId_and_habitId', (q) => q.eq('taskId', row.headTaskId).eq('habitId', row.habitId))
      .unique()
    if (head && !link) flag('link_missing')
    if (link?.counting) flag('link_counting')
    if (row.rootTaskId !== row.headTaskId) {
      const rootId = row.rootTaskId as Id<'tasks'>
      const reminder = await ctx.db
        .query('reminders')
        .withIndex('by_owner_taskId', (q) => q.eq('owner.taskId', rootId))
        .first()
      if (reminder) flag('reminder_on_root')
      const rootLink = await ctx.db
        .query('habitLinks')
        .withIndex('by_taskId_and_habitId', (q) => q.eq('taskId', rootId))
        .first()
      if (rootLink) flag('link_on_root')
    }
  }
  return {
    peeled: page.page.length,
    headsDeleted,
    problems,
    continueCursor: page.continueCursor,
    isDone: page.isDone,
  }
}

export const scanRootsPage = internalQuery({
  args: { table: v.union(v.literal('tasks'), v.literal('seriesPeels')), cursor: v.union(v.string(), v.null()) },
  handler: scanSeriesRoots,
})

export const classifyRoot = internalQuery({
  args: { rootTaskId: v.string(), nowMs: v.number() },
  handler: classifySeriesRoot,
})

export const peelRoot = internalMutation({
  args: { rootTaskId: v.string(), nowMs: v.number() },
  handler: peelSeriesRoot,
})

export const checkPage = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: checkSeriesPeels,
})

/** Every Series root: each Recurrence member's root, plus every peeled root (its head no longer carries Recurrence). */
export const collectRootIds = async (
  scan: (args: { table: ScanTable; cursor: string | null }) => Promise<ScanPage>,
): Promise<string[]> => {
  const rootIds = new Set<string>()
  for (const table of ['tasks', 'seriesPeels'] as const) {
    let cursor: string | null = null
    for (;;) {
      const page: ScanPage = await scan({ table, cursor })
      forEach(page.rootIds, (rootId) => rootIds.add(rootId))
      if (page.isDone) break
      cursor = page.continueCursor
    }
  }
  return Array.from(rootIds)
}

const scanFrom = (ctx: ActionCtx) => async (args: { table: ScanTable; cursor: string | null }) =>
  await ctx.runQuery(internal.migrations.seriesToHabit.scanRootsPage, args)

const classifyAll = async (ctx: ActionCtx, nowMs: number): Promise<SeriesToHabitTally> =>
  await tallyRoots(
    await collectRootIds(scanFrom(ctx)),
    async (rootTaskId) => await ctx.runQuery(internal.migrations.seriesToHabit.classifyRoot, { rootTaskId, nowMs }),
  )

/**
 * Series to Habit migration (ADR-0025). Run by hand after deploy, in this order:
 * `npx convex run --prod migrations/seriesToHabit:dryRun`, then `:run`, then `:check`.
 * Each Series root is read and peeled in its own transaction. A root that throws lands in `failed` with its
 * id and error, and the run goes on. A repeat run reports peeled roots as alreadyPeeled.
 * The ADR's write freeze on Pause / RRULE / Complete is not implemented. Each peel re-reads its root inside
 * its own transaction, so a concurrent write lands wholly before or after that root's peel.
 */
export const dryRun = internalAction({
  args: {},
  handler: async (ctx): Promise<SeriesToHabitTally> => await classifyAll(ctx, Date.now()),
})

export const run = internalAction({
  args: {},
  handler: async (ctx): Promise<SeriesToHabitTally> => {
    const nowMs = Date.now()
    return await tallyRoots(
      await collectRootIds(scanFrom(ctx)),
      async (rootTaskId) => await ctx.runMutation(internal.migrations.seriesToHabit.peelRoot, { rootTaskId, nowMs }),
    )
  },
})

export const check = internalAction({
  args: {},
  handler: async (ctx): Promise<SeriesToHabitCheck> => {
    const problems: Record<CheckProblem, number> = {
      head_has_recurrence: 0,
      head_has_tracking: 0,
      habit_missing: 0,
      habit_fields: 0,
      habit_phase: 0,
      link_missing: 0,
      link_counting: 0,
      reminder_on_root: 0,
      link_on_root: 0,
    }
    const problemSample: SeriesToHabitCheck['problemSample'] = []
    let peeledHabits = 0
    let headsDeleted = 0
    let cursor: string | null = null
    for (;;) {
      const page: Awaited<ReturnType<typeof checkSeriesPeels>> = await ctx.runQuery(
        internal.migrations.seriesToHabit.checkPage,
        { cursor },
      )
      peeledHabits += page.peeled
      headsDeleted += page.headsDeleted
      forEach(page.problems, (row) => {
        problems[row.problem] += 1
      })
      problemSample.push(...take(page.problems, PROBLEM_SAMPLE_LIMIT - problemSample.length))
      if (page.isDone) break
      cursor = page.continueCursor
    }
    const remaining = await classifyAll(ctx, Date.now())
    return {
      peeledHabits,
      headsDeleted,
      stillEligible: remaining.peel,
      stillEligibleFailed: remaining.failed,
      problems,
      problemSample,
      ok: sum(values(problems)) === 0 && remaining.peel.total === 0 && remaining.failed.total === 0,
    }
  },
})
