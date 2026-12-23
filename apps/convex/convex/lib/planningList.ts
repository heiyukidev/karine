import { compact, every, filter, flatMap, get, includes, indexOf, map, orderBy, some, uniqBy } from 'lodash'
import { addLocalDays, startOfLocalDay } from '@karine/datetime'
import { TaskStatus } from '@karine/types'
import { SERIES_KIND, seriesState } from '@karine/types/series'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { loadOrgVisibleTasks, loadTeamTasks, type TaskLoadNarrowing } from './orgVisibleTaskLoad'
import { loadSeries } from './series'
import { canonicalTaskSort, fromConvexTask, type ConvexTaskDoc } from './taskDoc'
import { unionTasksById } from './taskShareAuthz'
import { expandPlanningListWithVirtuals } from './virtualOccurrences'

const DAY_MS = 86_400_000

/**
 * Planning list module: owns the filter → window → Virtual expansion → canonical
 * sort recipe behind one interface. `tasks.ts` list handlers are thin adapters
 * over it. Virtual expansion itself stays in `lib/virtualOccurrences.ts` — this
 * module calls it.
 */
export type PlanningListFilters = {
  status?: string
  priorities?: string[]
  tagIds?: string[]
  /** Every one of `tagIds` must be on the Task; otherwise any one of them matches. */
  allTags?: boolean
  noTags?: boolean
  title?: string
  afterDueDate?: number
  beforeDueDate?: number
  /** Skips the afterDueDate/beforeDueDate persisted filter; the pair still shapes the expansion window. */
  skipDueDateFilter?: boolean
  /** Keeps tasks completed within the local day starting at this timestamp. */
  completedAt?: number
  beforeCompletedAt?: number
}

const matchesBaseFilters = (task: ConvexTaskDoc, filters: PlanningListFilters): boolean => {
  if (filters.status && task.status !== filters.status) return false
  if (filters.priorities && filters.priorities.length > 0 && !includes(filters.priorities, task.priority)) return false
  if (filters.noTags && task.tagIds && task.tagIds.length > 0) return false
  const tagMatch = filters.allTags ? every : some
  if (filters.tagIds && filters.tagIds.length > 0 && !tagMatch(filters.tagIds, (id) => includes(task.tagIds, id)))
    return false
  if (filters.title && !includes((task.title ?? '').toLowerCase(), filters.title.toLowerCase())) return false
  return true
}

const matchesDateFilters = (task: ConvexTaskDoc, filters: PlanningListFilters): boolean => {
  if (!filters.skipDueDateFilter) {
    if (filters.afterDueDate !== undefined && (typeof task.dueTime !== 'number' || task.dueTime < filters.afterDueDate))
      return false
    if (
      filters.beforeDueDate !== undefined &&
      (typeof task.dueTime !== 'number' || task.dueTime >= filters.beforeDueDate)
    )
      return false
  }
  if (filters.completedAt !== undefined) {
    if (typeof task.completedAt !== 'number') return false
    const dayEnd = filters.completedAt + DAY_MS
    if (task.completedAt < filters.completedAt || task.completedAt > dayEnd) return false
  }
  if (
    filters.beforeCompletedAt !== undefined &&
    (typeof task.completedAt !== 'number' || task.completedAt >= filters.beforeCompletedAt)
  )
    return false
  return true
}

/**
 * Builds a sorted planning list from pre-fetched task rows: applies base and
 * due-date filters, resolves the recurring-expansion window, expands Karine-owned
 * Series into Virtual occurrence cards for active listings, and canonically sorts.
 */
export const buildPlanningList = (opts: {
  allTasks: ConvexTaskDoc[]
  filters?: PlanningListFilters
  /** Moves the expansion window start without filtering persisted tasks; ignored when afterDueDate is set. */
  virtualWindowStart?: number
  nowMs: number
}): ConvexTaskDoc[] => {
  const filters = opts.filters ?? {}
  const baseFilter = (task: ConvexTaskDoc) => matchesBaseFilters(task, filters)

  const persisted = filter(opts.allTasks, (task) => baseFilter(task) && matchesDateFilters(task, filters))

  const isActiveList = !filters.status || filters.status === 'active'
  if (!isActiveList) return canonicalTaskSort(persisted)

  const { nowMs } = opts
  const windowEnd = filters.beforeDueDate ?? addLocalDays(nowMs, 31, 'UTC')
  // A list that ends by now (Late: beforeDueDate at today's start) expands over an empty window, so each Series
  // shows only as its current open slot, like on Today, and not as its stale Series head.
  const windowStart =
    filters.afterDueDate ??
    (windowEnd <= nowMs ? windowEnd : (opts.virtualWindowStart ?? startOfLocalDay(nowMs, 'UTC')))
  if (filters.afterDueDate !== undefined && windowEnd <= windowStart) return canonicalTaskSort(persisted)

  return canonicalTaskSort(
    expandPlanningListWithVirtuals({
      allTasks: opts.allTasks,
      persisted,
      windowStart,
      windowEnd,
      baseFilter,
      nowMs,
    }),
  )
}

/**
 * Which rows a planning load reads for these filters. A status reads that status. With no status, a due range
 * the list filters on reads only Tasks due inside it; with neither, the list can show any Task, so every row is read.
 */
export type PlanningLoadNarrowing = TaskLoadNarrowing

export const planningLoadNarrowing = (filters: PlanningListFilters = {}): PlanningLoadNarrowing => {
  if (filters.status) return { status: filters.status }
  if (filters.skipDueDateFilter) return {}
  if (filters.afterDueDate === undefined && filters.beforeDueDate === undefined) return {}
  return { dueRange: { after: filters.afterDueDate, before: filters.beforeDueDate } }
}

/** Whether `buildPlanningList` expands Series for this load, so it needs their rows beyond what was read. */
const expandsSeries = (narrowing: PlanningLoadNarrowing): boolean =>
  narrowing.status === TaskStatus.active || (narrowing.status === undefined && narrowing.dueRange !== undefined)

/**
 * Every row of each Karine-active Series with a row in `seeds` that could head it, kept to the rows a full load
 * reads (`inScope`). An active list picks Series heads among active rows; a list of any status, among every row.
 * Either way the Series' done and archived rows decide which Slot is open, so they load too.
 */
const loadKarineActiveSeriesRows = async (
  ctx: QueryCtx,
  seeds: Doc<'tasks'>[],
  status: string | undefined,
  inScope: (row: Doc<'tasks'>) => boolean,
): Promise<Doc<'tasks'>[]> => {
  const seriesTasks = uniqBy(
    filter(
      seeds,
      (task) =>
        (status === undefined || task.status === status) &&
        get(seriesState(fromConvexTask(task)), 'kind') === SERIES_KIND.karineActive,
    ),
    (task) => String(task.recurrence?.rootTaskId ?? task._id),
  )
  const series = await Promise.all(map(seriesTasks, (task) => loadSeries(ctx, task._id, task)))
  const seriesRows = flatMap(series, (context) => context?.members ?? [])
  return filter(seriesRows, inScope)
}

/**
 * Rows of these Lists that could head a Karine-active Series on a list of any status: a Karine-active head has
 * a live recurrence (`recurrence.isActive` is never missing on a recurring row).
 */
const loadLiveRecurrenceRows = async (ctx: QueryCtx, teamIds: string[]): Promise<Doc<'tasks'>[]> =>
  flatMap(
    await Promise.all(
      map(teamIds, (teamId) =>
        ctx.db
          .query('tasks')
          .withIndex('by_teamId_and_recurrence_isActive', (q) => q.eq('teamId', teamId).eq('recurrence.isActive', true))
          .collect(),
      ),
    ),
  )

/** Position of `value` in `list`, or undefined when it isn't there. */
const rankIn = (list: string[], value: string): number | undefined => {
  const rank = indexOf(list, value)
  return rank < 0 ? undefined : rank
}

/**
 * A narrowed load in the order a full load returns the same rows, so the canonical sort breaks ties as before:
 * each List's rows in `rankOf` order by creation, then the rest (placed Tasks) as they came.
 */
const inFullLoadOrder = (rows: Doc<'tasks'>[], rankOf: (row: Doc<'tasks'>) => number | undefined): Doc<'tasks'>[] => {
  const ranked = map(rows, (row, index) => {
    const rank = rankOf(row)
    return { row, key: rank === undefined ? [Infinity, index] : [rank, row._creationTime] }
  })
  return map(orderBy(ranked, [(entry) => entry.key[0], (entry) => entry.key[1]]), 'row')
}

/**
 * Fetch port: org-visible Tasks for the given Lists (adapter over Org-visible Task load), narrowed to the rows
 * `buildPlanningList` can show for `filters` (see `planningLoadNarrowing`), plus the Series rows its Virtual
 * expansion needs.
 */
export const loadPlanningTasksForUser = async (
  ctx: QueryCtx,
  params: { userId: string; teamIds: string[]; filters?: PlanningListFilters },
): Promise<Doc<'tasks'>[]> => {
  const narrowing = planningLoadNarrowing(params.filters)
  const { tasks } = await loadOrgVisibleTasks(ctx, { userId: params.userId, teamIds: params.teamIds, ...narrowing })
  if (!expandsSeries(narrowing)) return tasks

  const seeds = narrowing.status ? tasks : [...tasks, ...(await loadLiveRecurrenceRows(ctx, params.teamIds))]
  const inScope = (row: Doc<'tasks'>) => includes(params.teamIds, row.teamId)
  const seriesRows = await loadKarineActiveSeriesRows(ctx, seeds, narrowing.status, inScope)
  // A List row outranks its placed copy, as in a full load (the placed copy has no `publicToken` for a non-owner).
  return inFullLoadOrder(unionTasksById(seriesRows, tasks), (row) => rankIn(params.teamIds, row.teamId))
}

/**
 * Fetch port for owner-scoped lists: the given Lists' Tasks plus the owners' Tasks on no List, or every owner
 * Task when no Lists are given; narrowed like `loadPlanningTasksForUser`.
 */
export const loadPlanningTasksForOwners = async (
  ctx: QueryCtx,
  params: { ownerCandidates: string[]; teamIds?: string[]; filters?: PlanningListFilters },
): Promise<Doc<'tasks'>[]> => {
  const ownerCandidates = compact(params.ownerCandidates)
  const teamIds = params.teamIds ?? []
  const narrowing = planningLoadNarrowing(params.filters)

  if (teamIds.length === 0) {
    const { status } = narrowing
    const ownerTaskSets = await Promise.all(
      map(ownerCandidates, (ownerId) =>
        status
          ? ctx.db
              .query('tasks')
              .withIndex('by_ownerId_status', (q) => q.eq('ownerId', ownerId).eq('status', status))
              .collect()
          : ctx.db
              .query('tasks')
              .withIndex('by_ownerId', (q) => q.eq('ownerId', ownerId))
              .collect(),
      ),
    )
    const tasks = uniqBy(flatMap(ownerTaskSets), (task) => task._id as string)
    // Owner reads narrow by status only, so a due range alone doesn't expand from a partial load.
    if (!expandsSeries({ status })) return tasks
    const ownerRank = (row: Doc<'tasks'>) => rankIn(ownerCandidates, row.ownerId)
    const seriesRows = await loadKarineActiveSeriesRows(ctx, tasks, status, (row) => ownerRank(row) !== undefined)
    return inFullLoadOrder(unionTasksById(tasks, seriesRows), ownerRank)
  }

  const [teamTasks, ownerOnlyTaskSets] = await Promise.all([
    loadTeamTasks(ctx, teamIds, narrowing),
    Promise.all(
      map(ownerCandidates, (ownerId) =>
        ctx.db
          .query('tasks')
          .withIndex('by_ownerId_and_teamId', (q) => q.eq('ownerId', ownerId).eq('teamId', ''))
          .collect(),
      ),
    ),
  ])
  const tasks = uniqBy([...teamTasks, ...flatMap(ownerOnlyTaskSets)], (task) => task._id as string)
  if (!expandsSeries(narrowing)) return tasks

  // Teamless rows (`teamId: ''`) rank after every List, owner by owner, as the full load returns them.
  const rankOf = (row: Doc<'tasks'>) => {
    const teamRank = rankIn(teamIds, row.teamId)
    if (teamRank !== undefined) return teamRank
    const ownerRank = row.teamId ? undefined : rankIn(ownerCandidates, row.ownerId)
    return ownerRank === undefined ? undefined : teamIds.length + ownerRank
  }
  const seeds = narrowing.status ? tasks : [...tasks, ...(await loadLiveRecurrenceRows(ctx, teamIds))]
  const seriesRows = await loadKarineActiveSeriesRows(ctx, seeds, narrowing.status, (row) => rankOf(row) !== undefined)
  return inFullLoadOrder(unionTasksById(tasks, seriesRows), rankOf)
}
