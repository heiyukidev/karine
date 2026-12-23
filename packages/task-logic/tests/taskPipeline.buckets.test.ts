import { beforeEach, describe, expect, it } from 'vitest'
import { find, map, sortBy } from 'lodash'
import type { Task } from '@karine/types'
import { Priority, TaskStatus } from '@karine/types'
import {
  ALL_DATE_BUCKETS,
  type BucketDef,
  DEFAULT_SORT,
  DUE_BEFORE_TOMORROW,
  LATER,
  NEWEST_FIRST_SORT,
  NEXT_7_DAYS,
  NO_DUE_DATE,
  OVERDUE,
  type PipelineConfig,
  processTaskPipeline,
  TODAY,
  TODAY_BUCKETS,
  type TaskPredicate,
} from '../pipeline'

const CLOCK = { nowMs: 1749988800000, timezone: 'UTC' }
const TODAY_MS = 1749945600000
const TOMORROW_MS = 1750032000000
const NEXT_7_END = 1750636800000

let counter = 0

function makeTask(overrides: Partial<Task> = {}): Task {
  counter++
  return {
    id: `task_${counter}`,
    createdAt: Date.now() - counter * 1000,
    title: 'Task',
    status: TaskStatus.active,
    ownerId: 'owner_1',
    teamId: 'team_1',
    priority: Priority.Neutral,
    ...overrides,
  }
}

function bucketKeys(buckets: readonly { readonly key: string }[]): string[] {
  return map(buckets, 'key')
}

function tasksInBucket(
  buckets: readonly { readonly key: string; readonly tasks: readonly Task[] }[],
  key: string,
): Task[] {
  const b = find(buckets, (x) => x.key === key)
  return b ? [...b.tasks] : []
}

describe('processTaskPipeline', () => {
  beforeEach(() => {
    counter = 0
  })

  describe('sorting', () => {
    it('sorts High before Medium before Low before missing priority', () => {
      const low = makeTask({ priority: Priority.Low, dueTime: undefined })
      const high = makeTask({ priority: Priority.High, dueTime: undefined })
      const none = makeTask({ dueTime: undefined })
      const medium = makeTask({ priority: Priority.Medium, dueTime: undefined })
      const tasks = [low, high, none, medium]
      const { rootTasks } = processTaskPipeline(tasks, { sort: DEFAULT_SORT }, CLOCK)
      expect(map(rootTasks, 'id')).toEqual(map([high, medium, low, none], 'id'))
    })

    it('sorts completed tasks with status completed by completedAt ascending', () => {
      const base = { status: TaskStatus.completed, dueTime: undefined }
      const a = makeTask({ ...base, completedAt: 100 })
      const b = makeTask({ ...base, completedAt: 300 })
      const c = makeTask({ ...base, completedAt: 200 })
      const { rootTasks } = processTaskPipeline([b, c, a], { sort: DEFAULT_SORT }, CLOCK)
      expect(map(rootTasks, 'completedAt')).toEqual([100, 200, 300])
    })

    it('breaks ties by dueTime then createdAt when priority matches', () => {
      const t1 = makeTask({
        priority: Priority.Medium,
        dueTime: TODAY_MS + 1,
        createdAt: 50,
      })
      const t2 = makeTask({
        priority: Priority.Medium,
        dueTime: TODAY_MS + 2,
        createdAt: 40,
      })
      const t3 = makeTask({
        priority: Priority.Medium,
        dueTime: TODAY_MS + 1,
        createdAt: 60,
      })
      const { rootTasks } = processTaskPipeline([t2, t3, t1], { sort: DEFAULT_SORT }, CLOCK)
      expect(map(rootTasks, 'id')).toEqual([t1.id, t3.id, t2.id])
    })

    it('uses NEWEST_FIRST_SORT when provided instead of default', () => {
      const old = makeTask({ createdAt: 100, dueTime: undefined })
      const young = makeTask({ createdAt: 500, dueTime: undefined })
      const { rootTasks } = processTaskPipeline([old, young], { sort: NEWEST_FIRST_SORT }, CLOCK)
      expect(map(rootTasks, 'createdAt')).toEqual([500, 100])
    })
  })

  describe('tree splitting (flattenHierarchy: false)', () => {
    const nestedConfig: PipelineConfig = { flat: true, flattenHierarchy: false }

    it('places tasks with parentId only in childrenMap, not in rootTasks', () => {
      const root = makeTask({ dueTime: undefined })
      const child = makeTask({ parentId: root.id, dueTime: undefined })
      const { rootTasks, childrenMap } = processTaskPipeline([root, child], nestedConfig, CLOCK)
      expect(map(rootTasks, 'id')).toEqual([root.id])
      expect(childrenMap.get(root.id)).toEqual([child])
    })

    it('includes tasks without parentId in rootTasks', () => {
      const a = makeTask({ dueTime: undefined })
      const b = makeTask({ dueTime: undefined })
      const { rootTasks } = processTaskPipeline([a, b], nestedConfig, CLOCK)
      expect(map(rootTasks, 'id')).toContain(a.id)
      expect(map(rootTasks, 'id')).toContain(b.id)
    })

    it('groups children by parentId in childrenMap', () => {
      const p = makeTask({ dueTime: undefined })
      const c1 = makeTask({ parentId: p.id, dueTime: undefined })
      const c2 = makeTask({ parentId: p.id, dueTime: undefined })
      const { childrenMap } = processTaskPipeline([p, c1, c2], nestedConfig, CLOCK)
      const kids = childrenMap.get(p.id) ?? []
      expect(sortBy(map(kids, 'id'))).toEqual(sortBy([c1.id, c2.id]))
    })
  })

  describe('flat hierarchy (default)', () => {
    it('treats tasks with parentId as top-level rows in rootTasks', () => {
      const root = makeTask({ dueTime: undefined })
      const child = makeTask({ parentId: root.id, dueTime: undefined })
      const { rootTasks, childrenMap } = processTaskPipeline([root, child], { flat: true }, CLOCK)
      expect(sortBy(map(rootTasks, 'id'))).toEqual(sortBy([root.id, child.id]))
      expect(childrenMap.size).toBe(0)
    })
  })

  describe('date bucketing', () => {
    const cfg: PipelineConfig = { buckets: ALL_DATE_BUCKETS }

    it('puts a task that started yesterday in the Late bucket', () => {
      const t = makeTask({ dueTime: TODAY_MS - 24 * 60 * 60 * 1000 })
      const { buckets } = processTaskPipeline([t], cfg, CLOCK)
      expect(map(tasksInBucket(buckets, 'overdue'), 'id')).toEqual([t.id])
    })

    it('titles the date buckets by start, with Late for a passed start', () => {
      const tasks = [
        makeTask({ dueTime: TODAY_MS - 24 * 60 * 60 * 1000 }),
        makeTask({ dueTime: TODAY_MS + 60 * 60 * 1000 }),
        makeTask({ dueTime: TODAY_MS + 3 * 24 * 60 * 60 * 1000 }),
        makeTask({ dueTime: TODAY_MS + 10 * 24 * 60 * 60 * 1000 }),
        makeTask({ dueTime: undefined }),
      ]
      const { buckets } = processTaskPipeline(tasks, cfg, CLOCK)
      expect(map(buckets, 'label')).toEqual(['Late', 'Today', 'Next 7 Days', 'Later', 'No start date'])
    })

    it('puts a task due today after midnight in the today bucket', () => {
      const t = makeTask({ dueTime: TODAY_MS + 60 * 60 * 1000 })
      const { buckets } = processTaskPipeline([t], cfg, CLOCK)
      expect(map(tasksInBucket(buckets, 'today'), 'id')).toEqual([t.id])
    })

    it('puts a task due in three days in next7Days', () => {
      const threeDays = TODAY_MS + 3 * 24 * 60 * 60 * 1000
      const t = makeTask({ dueTime: threeDays })
      const { buckets } = processTaskPipeline([t], cfg, CLOCK)
      expect(map(tasksInBucket(buckets, 'next7Days'), 'id')).toEqual([t.id])
    })

    it('puts a task due in ten days in later', () => {
      const tenDays = TODAY_MS + 10 * 24 * 60 * 60 * 1000
      const t = makeTask({ dueTime: tenDays })
      const { buckets } = processTaskPipeline([t], cfg, CLOCK)
      expect(map(tasksInBucket(buckets, 'later'), 'id')).toEqual([t.id])
    })

    it('puts a task with no dueTime in noDueDate', () => {
      const t = makeTask({ dueTime: undefined })
      const { buckets } = processTaskPipeline([t], cfg, CLOCK)
      expect(map(tasksInBucket(buckets, 'noDueDate'), 'id')).toEqual([t.id])
    })

    it('treats dueTime exactly at todayStartMs as today, not overdue', () => {
      const t = makeTask({ dueTime: TODAY_MS })
      const { buckets } = processTaskPipeline([t], cfg, CLOCK)
      expect(map(tasksInBucket(buckets, 'today'), 'id')).toEqual([t.id])
      expect(tasksInBucket(buckets, 'overdue')).toEqual([])
    })

    it('treats dueTime exactly at tomorrowStartMs as next7Days, not today', () => {
      const t = makeTask({ dueTime: TOMORROW_MS })
      const { buckets } = processTaskPipeline([t], cfg, CLOCK)
      expect(map(tasksInBucket(buckets, 'next7Days'), 'id')).toEqual([t.id])
      expect(tasksInBucket(buckets, 'today')).toEqual([])
    })

    it('treats dueTime exactly at next7DaysEndMs as later, not next7Days', () => {
      const t = makeTask({ dueTime: NEXT_7_END })
      const { buckets } = processTaskPipeline([t], cfg, CLOCK)
      expect(map(tasksInBucket(buckets, 'later'), 'id')).toEqual([t.id])
      expect(tasksInBucket(buckets, 'next7Days')).toEqual([])
    })
  })

  describe('first-match-wins ordering', () => {
    it('assigns a bucket at order 2.5 before the later bucket at order 3', () => {
      const highLater = makeTask({
        priority: Priority.High,
        dueTime: TODAY_MS + 20 * 24 * 60 * 60 * 1000,
      })
      const bucketsDef: BucketDef[] = [
        OVERDUE,
        TODAY,
        NEXT_7_DAYS,
        {
          key: 'highLater',
          label: 'High later',
          order: 2.5,
          match: (task) => task.priority === Priority.High,
        },
        LATER,
        NO_DUE_DATE,
      ]
      const { buckets } = processTaskPipeline([highLater], { buckets: bucketsDef }, CLOCK)
      expect(map(tasksInBucket(buckets, 'highLater'), 'id')).toEqual([highLater.id])
      expect(tasksInBucket(buckets, 'later')).toEqual([])
    })

    it('orders buckets by order field, not by array position', () => {
      const t = makeTask({ dueTime: TODAY_MS + 60 * 1000 })
      const shuffled: BucketDef[] = [LATER, NO_DUE_DATE, NEXT_7_DAYS, OVERDUE, TODAY]
      const a = processTaskPipeline([t], { buckets: ALL_DATE_BUCKETS }, CLOCK)
      const b = processTaskPipeline([t], { buckets: shuffled }, CLOCK)
      expect(bucketKeys(a.buckets)).toEqual(bucketKeys(b.buckets))
      expect(map(a.buckets, (x) => map(x.tasks, 'id'))).toEqual(map(b.buckets, (x) => map(x.tasks, 'id')))
    })
  })

  describe('catchAll bucket', () => {
    const catchAllDef: BucketDef = {
      key: 'rest',
      label: 'Rest',
      order: 100,
      catchAll: true,
      match: () => true,
    }

    it('sends unclaimed tasks to the catch-all bucket when it is last and matches all', () => {
      const onlyToday = makeTask({ dueTime: TODAY_MS + 1000 })
      const bucketsDef: BucketDef[] = [OVERDUE, { ...catchAllDef, order: 100 }]
      const { buckets } = processTaskPipeline([onlyToday], { buckets: bucketsDef }, CLOCK)
      expect(map(tasksInBucket(buckets, 'rest'), 'id')).toEqual([onlyToday.id])
    })

    it('sends tasks that match no specific bucket to a trailing match-all bucket', () => {
      const odd = makeTask({ dueTime: undefined, priority: Priority.Low })
      const bucketsDef: BucketDef[] = [
        {
          key: 'onlyHigh',
          label: 'Only high',
          order: 0,
          match: (task) => task.priority === Priority.High,
        },
        { ...catchAllDef, order: 1 },
      ]
      const { buckets } = processTaskPipeline([odd], { buckets: bucketsDef }, CLOCK)
      expect(map(tasksInBucket(buckets, 'rest'), 'id')).toEqual([odd.id])
    })

    it('drops tasks from bucket output when no bucket matches and there is no catch-all', () => {
      const t = makeTask({ dueTime: undefined })
      const { buckets } = processTaskPipeline([t], { buckets: [OVERDUE, TODAY, NEXT_7_DAYS, LATER] }, CLOCK)
      expect(buckets).toEqual([])
    })
  })

  describe('empty handling', () => {
    it('sets isEmpty true when input is empty', () => {
      const r = processTaskPipeline([], { buckets: ALL_DATE_BUCKETS }, CLOCK)
      expect(r.isEmpty).toBe(true)
      expect(r.rootTasks).toEqual([])
    })

    it('sets isEmpty true when all root tasks are filtered out', () => {
      const child = makeTask({ parentId: 'p', dueTime: undefined })
      const onlyHigh: TaskPredicate = (task) => task.priority === Priority.High
      const r = processTaskPipeline([child], { buckets: ALL_DATE_BUCKETS, filters: [onlyHigh] }, CLOCK)
      expect(r.isEmpty).toBe(true)
    })

    it('sets isEmpty false when there are root tasks after filters', () => {
      const t = makeTask({ dueTime: undefined })
      const r = processTaskPipeline([t], { buckets: ALL_DATE_BUCKETS }, CLOCK)
      expect(r.isEmpty).toBe(false)
    })

    it('omits empty buckets from the result', () => {
      const t = makeTask({ dueTime: TODAY_MS })
      const { buckets } = processTaskPipeline([t], { buckets: ALL_DATE_BUCKETS }, CLOCK)
      expect(find(buckets, (b) => b.key === 'overdue')).toBeUndefined()
      expect(find(buckets, (b) => b.key === 'today')).toBeDefined()
    })
  })

  describe('filters', () => {
    const onlyHigh: TaskPredicate = (task) => task.priority === Priority.High

    it('removes tasks that fail a single filter', () => {
      const hi = makeTask({ priority: Priority.High, dueTime: undefined })
      const lo = makeTask({ priority: Priority.Low, dueTime: undefined })
      const { rootTasks } = processTaskPipeline([hi, lo], { filters: [onlyHigh], flat: true }, CLOCK)
      expect(map(rootTasks, 'id')).toEqual([hi.id])
    })

    it('composes multiple filters with AND logic', () => {
      const a = makeTask({ priority: Priority.High, dueTime: TODAY_MS })
      const b = makeTask({ priority: Priority.High, dueTime: undefined })
      const c = makeTask({ priority: Priority.Low, dueTime: TODAY_MS })
      const hasDue: TaskPredicate = (task) => task.dueTime != null
      const { rootTasks } = processTaskPipeline([a, b, c], { filters: [onlyHigh, hasDue], flat: true }, CLOCK)
      expect(map(rootTasks, 'id')).toEqual([a.id])
    })
  })

  describe('flat mode', () => {
    it('returns an empty buckets array', () => {
      const t = makeTask({ dueTime: undefined })
      const r = processTaskPipeline([t], { flat: true, buckets: ALL_DATE_BUCKETS }, CLOCK)
      expect(r.buckets).toEqual([])
    })

    it('returns filtered rootTasks as the flat list', () => {
      const a = makeTask({ dueTime: undefined })
      const b = makeTask({ dueTime: undefined })
      const r = processTaskPipeline([a, b], { flat: true }, CLOCK)
      expect(sortBy(map(r.rootTasks, 'id'))).toEqual(sortBy([a.id, b.id]))
    })

    it('still applies filters in flat mode', () => {
      const hi = makeTask({ priority: Priority.High, dueTime: undefined })
      const lo = makeTask({ priority: Priority.Low, dueTime: undefined })
      const onlyHigh: TaskPredicate = (task) => task.priority === Priority.High
      const r = processTaskPipeline([hi, lo], { flat: true, filters: [onlyHigh] }, CLOCK)
      expect(map(r.rootTasks, 'id')).toEqual([hi.id])
    })
  })

  describe('edge cases', () => {
    it('handles empty input', () => {
      const r = processTaskPipeline([], {}, CLOCK)
      expect(r.rootTasks).toEqual([])
      expect(r.buckets).toEqual([])
      expect(r.isEmpty).toBe(true)
    })

    it('handles all tasks landing in one bucket', () => {
      const tasks = map([1, 2, 3], () => makeTask({ dueTime: TODAY_MS + 1000 }))
      const { buckets } = processTaskPipeline(tasks, { buckets: TODAY_BUCKETS }, CLOCK)
      expect(buckets.length).toBe(1)
      expect(buckets[0].key).toBe('today')
      expect(buckets[0].tasks.length).toBe(3)
    })

    it('handles a single task', () => {
      const t = makeTask({ dueTime: undefined })
      const r = processTaskPipeline([t], { buckets: ALL_DATE_BUCKETS }, CLOCK)
      expect(r.rootTasks).toEqual([t])
      expect(r.isEmpty).toBe(false)
    })

    it('treats null and undefined dueTime like no due date for NO_DUE_DATE', () => {
      const withNull = {
        ...makeTask({ dueTime: undefined }),
        dueTime: null,
      } as unknown as Task
      const withUndef = makeTask({ dueTime: undefined })
      const { buckets } = processTaskPipeline([withNull, withUndef], { buckets: ALL_DATE_BUCKETS }, CLOCK)
      const noDue = tasksInBucket(buckets, 'noDueDate')
      expect(sortBy(map(noDue, 'id'))).toEqual(sortBy([withNull.id, withUndef.id]))
    })

    it('DUE_BEFORE_TOMORROW excludes tasks due on or after tomorrow from TODAY_BUCKETS', () => {
      const weekAway = TODAY_MS + 7 * 24 * 60 * 60 * 1000
      const tasks = [makeTask({ dueTime: TODAY_MS + 3600000 }), makeTask({ dueTime: weekAway })]
      const { buckets } = processTaskPipeline(tasks, { buckets: TODAY_BUCKETS, filters: [DUE_BEFORE_TOMORROW] }, CLOCK)
      expect(buckets.length).toBe(1)
      expect(buckets[0].key).toBe('today')
      expect(buckets[0].tasks.length).toBe(1)
    })

    it('returns no buckets when no bucket definitions are provided', () => {
      const t = makeTask({ dueTime: undefined })
      const { buckets } = processTaskPipeline([t], {}, CLOCK)
      expect(buckets).toEqual([])
    })
  })
})
