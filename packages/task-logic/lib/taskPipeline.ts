import { createConsoleLogger, normalizeLogLevel } from '@karine/logger'
import { filter, find, get, groupBy, map, orderBy, sortBy, toPairs, trim } from 'lodash'
import type { Task } from '@karine/types'
import { priorityRank, TaskStatus } from '@karine/types'
import {
  computeDateContext,
  matchesLaterBucket,
  matchesNext7DaysBucket,
  matchesNoDueDateBucket,
  matchesOverdueBucket,
  matchesTodayBucket,
  type DateContext,
} from './dueScheduling'

const IS_PIPELINE_DEV =
  typeof (globalThis as { __DEV__?: boolean }).__DEV__ !== 'undefined' &&
  Boolean((globalThis as { __DEV__?: boolean }).__DEV__)

function isAutomatedTestEnv(): boolean {
  if (typeof process === 'undefined') return false
  const nodeEnv = get(process, 'env.NODE_ENV') as string | undefined
  const vitest = get(process, 'env.VITEST') as string | undefined
  const jestWorker = get(process, 'env.JEST_WORKER_ID') as string | undefined
  return nodeEnv === 'test' || vitest === 'true' || jestWorker !== undefined
}

function resolveTaskPipelineLogLevel(): string {
  const raw = typeof process !== 'undefined' ? (get(process, 'env.LOG_LEVEL') as string | undefined) : undefined
  if (raw !== undefined && trim(raw) !== '') return normalizeLogLevel(raw)
  if (isAutomatedTestEnv()) return 'silent'
  if (IS_PIPELINE_DEV) return 'warn'
  return 'silent'
}

const pipelineLog = createConsoleLogger({
  level: resolveTaskPipelineLogLevel(),
  defaultMeta: { component: 'taskPipeline' },
})

export type SortSpec = {
  readonly iteratees: ReadonlyArray<string | ((t: Task) => unknown)>
  readonly orders: ReadonlyArray<'asc' | 'desc'>
}

export type TaskPredicate = (task: Task, ctx: DateContext) => boolean

export type BucketDef = {
  readonly key: string
  readonly label: string
  readonly match: TaskPredicate
  readonly openDefault?: boolean
  readonly order: number
  readonly catchAll?: boolean
}

export type Bucket = {
  readonly key: string
  readonly label: string
  readonly tasks: readonly Task[]
  readonly openDefault: boolean
}

export type PipelineConfig = {
  readonly sort?: SortSpec
  readonly filters?: readonly TaskPredicate[]
  readonly buckets?: readonly BucketDef[]
  readonly flat?: boolean
  /** When true (default), ignore parentId for list display — every task is a top-level row. */
  readonly flattenHierarchy?: boolean
}

export type PipelineResult = {
  readonly buckets: readonly Bucket[]
  readonly rootTasks: readonly Task[]
  readonly childrenMap: Map<string, Task[]>
  readonly isEmpty: boolean
}

export const DEFAULT_SORT: SortSpec = {
  iteratees: [
    (t: Task) => (t.completedAt && t.status === TaskStatus.completed ? t.completedAt : 0),
    (t: Task) => priorityRank(t.priority),
    'dueTime',
    (t: Task) => t.createdAt ?? 0,
  ],
  orders: ['asc', 'asc', 'asc', 'asc'],
}

export const OVERDUE: BucketDef = {
  key: 'overdue',
  label: 'Late',
  match: matchesOverdueBucket,
  openDefault: true,
  order: 0,
}

export const TODAY: BucketDef = {
  key: 'today',
  label: 'Today',
  match: matchesTodayBucket,
  openDefault: true,
  order: 1,
}

export const NEXT_7_DAYS: BucketDef = {
  key: 'next7Days',
  label: 'Next 7 Days',
  match: matchesNext7DaysBucket,
  openDefault: false,
  order: 2,
}

export const LATER: BucketDef = {
  key: 'later',
  label: 'Later',
  match: matchesLaterBucket,
  openDefault: false,
  order: 3,
}

export const NO_DUE_DATE: BucketDef = {
  key: 'noDueDate',
  label: 'No start date',
  match: matchesNoDueDateBucket,
  openDefault: true,
  order: 4,
  catchAll: true,
}

export const ALL_DATE_BUCKETS: readonly BucketDef[] = [OVERDUE, TODAY, NEXT_7_DAYS, LATER, NO_DUE_DATE]

export const TODAY_BUCKETS: readonly BucketDef[] = [OVERDUE, TODAY]

export const DUE_DATE_SORT: SortSpec = {
  iteratees: ['dueTime', 'createdAt'],
  orders: ['asc', 'asc'],
}

export const PRIORITY_FIRST_SORT: SortSpec = {
  iteratees: [(t) => priorityRank(t.priority), 'dueTime', 'createdAt'],
  orders: ['asc', 'asc', 'asc'],
}

export const NEWEST_FIRST_SORT: SortSpec = {
  iteratees: ['createdAt'],
  orders: ['desc'],
}

export function sortTasks(tasks: readonly Task[], sortSpec?: SortSpec): Task[] {
  const spec = sortSpec ?? DEFAULT_SORT
  return orderBy(tasks, spec.iteratees, spec.orders)
}

export function splitTree(
  sortedTasks: readonly Task[],
  options?: { flattenHierarchy?: boolean },
): {
  rootTasks: Task[]
  childrenMap: Map<string, Task[]>
} {
  const flattenHierarchy = options?.flattenHierarchy ?? true
  if (flattenHierarchy) {
    return { rootTasks: [...sortedTasks], childrenMap: new Map() }
  }
  const rootTasks = filter(sortedTasks, (t) => !t.parentId)
  const grouped = groupBy(
    filter(sortedTasks, (t) => !!t.parentId),
    'parentId',
  )
  return { rootTasks, childrenMap: new Map(toPairs(grouped)) }
}

export function applyFilters(
  rootTasks: readonly Task[],
  filters: readonly TaskPredicate[] | undefined,
  dateCtx: DateContext,
): Task[] {
  let result: Task[] = [...rootTasks]
  for (const predicate of filters ?? []) {
    result = filter(result, (t) => predicate(t, dateCtx))
  }
  return result
}

export function assignBuckets(
  filteredRootTasks: readonly Task[],
  bucketDefs: readonly BucketDef[],
  dateCtx: DateContext,
): Bucket[] {
  const sortedDefs = sortBy([...bucketDefs], 'order')

  const catchAllCount = filter(sortedDefs, (d) => d.catchAll).length
  if (catchAllCount > 1) {
    pipelineLog.warn('[taskPipeline] Multiple buckets have catchAll: true; only one catch-all is supported.')
  }

  const keyToTasks = new Map<string, Task[]>()
  for (const def of sortedDefs) {
    keyToTasks.set(def.key, [])
  }

  for (const task of filteredRootTasks) {
    const def = find(sortedDefs, (d) => d.match(task, dateCtx))
    if (def) {
      keyToTasks.get(def.key)!.push(task)
    }
  }

  if (sortedDefs.length > 0) {
    let claimedCount = 0
    for (const tasks of keyToTasks.values()) {
      claimedCount += tasks.length
    }
    const unclaimedCount = filteredRootTasks.length - claimedCount
    if (unclaimedCount > 0) {
      pipelineLog.warn(
        `[taskPipeline] ${unclaimedCount} task(s) matched no bucket and were dropped from bucket output.`,
      )
    }
  }

  return filter(
    map(sortedDefs, (def) => ({
      key: def.key,
      label: def.label,
      tasks: keyToTasks.get(def.key) ?? [],
      openDefault: def.openDefault ?? false,
    })),
    (b) => b.tasks.length > 0,
  )
}

export function processTaskPipeline(
  tasks: readonly Task[],
  config: PipelineConfig = {},
  clock: { nowMs: number; timezone: string },
): PipelineResult {
  const dateCtx = computeDateContext(clock)
  const sorted = sortTasks(tasks, config.sort)
  const flattenHierarchy = config.flattenHierarchy ?? true
  const { rootTasks, childrenMap } = splitTree(sorted, { flattenHierarchy })
  const filteredRootTasks = applyFilters(rootTasks, config.filters, dateCtx)
  const isEmpty = filteredRootTasks.length === 0

  if (config.flat) {
    return {
      buckets: [],
      rootTasks: filteredRootTasks,
      childrenMap,
      isEmpty,
    }
  }

  const buckets = assignBuckets(filteredRootTasks, config.buckets ?? [], dateCtx)

  return {
    buckets,
    rootTasks: filteredRootTasks,
    childrenMap,
    isEmpty,
  }
}
