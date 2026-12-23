import { describe, expect, it } from 'vitest'
import { find, flatMap, get, includes, map, sortBy } from 'lodash'
import { Priority, TaskStatus, type Task } from '@karine/types'
import {
  ALL_DATE_BUCKETS,
  computeDateContext,
  formatTaskListDue,
  resolveTaskListPipelineConfig,
  resolveTaskListSurface,
} from '../pipeline'
import {
  displayWebList,
  formatSubtaskDueLabel,
  toSubtaskRows,
  visibleOccurrenceCount,
} from '@karine/task-logic/web-list'
import * as webList from '@karine/task-logic/web-list'

const UTC_NOON_MS = 1749988800000
const UTC_TODAY_START_MS = 1749945600000
const UTC_TOMORROW_START_MS = 1750032000000
const UTC_YESTERDAY_START_MS = 1749859200000
const UTC_PAST_TODAY_MS = UTC_NOON_MS - 60 * 60 * 1000
const UTC_FUTURE_TODAY_MS = UTC_NOON_MS + 60 * 60 * 1000
const UTC_TOMORROW_THIRTEEN_MS = UTC_TOMORROW_START_MS + 13 * 60 * 60 * 1000
const UTC_YESTERDAY_THIRTEEN_MS = UTC_YESTERDAY_START_MS + 13 * 60 * 60 * 1000
const CLOCK = { nowMs: UTC_NOON_MS, timezone: 'UTC' }

let counter = 0

function makeTask(overrides: Partial<Task> = {}): Task {
  counter += 1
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

const rootIds = (tasks: readonly Task[]) =>
  sortBy(map(displayWebList(tasks, { flat: true }, CLOCK).roots, (node) => node.task.id))

describe('displayWebList', () => {
  it('nests a child whose parent is in the fetch and does not also list that child as a root', () => {
    const parent = makeTask()
    const child = makeTask({ parentId: parent.id })
    const display = displayWebList([parent, child], { flat: true }, CLOCK)

    expect(map(display.roots, (node) => node.task.id)).toEqual([parent.id])
    expect(map(display.roots[0]?.children ?? [], (node) => node.task.id)).toEqual([child.id])
    expect(display.rootIdByTaskId.get(child.id)).toBe(parent.id)
  })

  it('keeps an orphan whose parent is absent as a root', () => {
    const orphan = makeTask({ parentId: 'missing_parent' })
    const display = displayWebList([orphan], { flat: true }, CLOCK)

    expect(rootIds([orphan])).toEqual([orphan.id])
    expect(display.roots[0]?.children).toEqual([])
    expect(display.rootIdByTaskId.get(orphan.id)).toBe(orphan.id)
  })

  it('lists a self-parent and each task in a two-cycle once, as roots', () => {
    const selfParent = makeTask()
    selfParent.parentId = selfParent.id
    const left = makeTask()
    const right = makeTask()
    left.parentId = right.id
    right.parentId = left.id
    const display = displayWebList([selfParent, left, right], { flat: true }, CLOCK)
    const placed = flatMap(display.roots, (node) => [node.task.id, ...map(node.children, (child) => child.task.id)])

    expect(sortBy(map(display.roots, (node) => node.task.id))).toEqual(sortBy([selfParent.id, left.id, right.id]))
    expect(sortBy(placed)).toEqual(sortBy([selfParent.id, left.id, right.id]))
    expect(flatMap(display.roots, (node) => node.children)).toEqual([])
    expect(display.rootIdByTaskId.get(selfParent.id)).toBe(selfParent.id)
    expect(display.rootIdByTaskId.get(left.id)).toBe(left.id)
    expect(display.rootIdByTaskId.get(right.id)).toBe(right.id)
  })

  it('nests a grandchild under its parent when the grandparent is in the fetch', () => {
    const grandparent = makeTask()
    const parent = makeTask({ parentId: grandparent.id })
    const child = makeTask({ parentId: parent.id })
    const display = displayWebList([child, grandparent, parent], { flat: true }, CLOCK)

    expect(map(display.roots, (node) => node.task.id)).toEqual([grandparent.id])
    expect(map(display.roots[0]?.children ?? [], (node) => node.task.id)).toEqual([parent.id])
    expect(map(display.roots[0]?.children[0]?.children ?? [], (node) => node.task.id)).toEqual([child.id])
    expect(display.rootIdByTaskId.get(child.id)).toBe(grandparent.id)
    expect(display.rootIdByTaskId.get(parent.id)).toBe(grandparent.id)
  })

  it('counts nested tasks in the parent bucket and does not also emit the child as a bucket row', () => {
    const parent = makeTask({ dueTime: UTC_TODAY_START_MS })
    const child = makeTask({ parentId: parent.id, dueTime: UTC_YESTERDAY_START_MS })
    const display = displayWebList([child, parent], { buckets: ALL_DATE_BUCKETS }, CLOCK)
    const today = display.buckets.find((bucket) => bucket.key === 'today')
    const bucketRootIds = flatMap(display.buckets, (bucket) => map(bucket.nodes, (node) => node.task.id))

    expect(today?.count).toBe(2)
    expect(bucketRootIds).toEqual([parent.id])
    expect(display.buckets.find((bucket) => bucket.key === 'overdue')).toBeUndefined()
    expect(display.rootIdByTaskId.get(child.id)).toBe(parent.id)
  })
})

describe('visibleOccurrenceCount', () => {
  it('counts a today parent and two children that are not due before tomorrow', () => {
    const surface = resolveTaskListSurface('today', 'web')
    const dueParent = makeTask({ dueTime: UTC_TODAY_START_MS })
    const undatedChild = makeTask({ parentId: dueParent.id, dueTime: null })
    const tomorrowChild = makeTask({ parentId: dueParent.id, dueTime: UTC_TOMORROW_START_MS })
    const undatedParent = makeTask()
    const earlyChild = makeTask({ parentId: undatedParent.id, dueTime: UTC_YESTERDAY_START_MS })
    const display = displayWebList(
      [dueParent, undatedChild, tomorrowChild, undatedParent, earlyChild],
      resolveTaskListPipelineConfig(get(surface, 'pipelineKind')),
      CLOCK,
    )
    const todayBucket = find(display.buckets, { key: 'today' })
    const visibleIds = flatMap(display.buckets, (bucket) =>
      flatMap(get(bucket, 'nodes'), (node) => [
        get(node, 'task.id'),
        ...map(get(node, 'children'), (child) => get(child, 'task.id')),
      ]),
    )

    expect(visibleOccurrenceCount(display, get(surface, 'view'))).toBe(3)
    expect(get(todayBucket, 'count')).toBe(3)
    expect(map(get(todayBucket, 'nodes'), (node) => get(node, 'task.id'))).toEqual([dueParent.id])
    expect(sortBy(map(get(todayBucket, ['nodes', 0, 'children']), (node) => get(node, 'task.id')))).toEqual(
      sortBy([undatedChild.id, tomorrowChild.id]),
    )
    expect(includes(visibleIds, earlyChild.id)).toBe(false)
    expect(includes(visibleIds, undatedParent.id)).toBe(false)
  })

  it('counts every node under roots on a flat view', () => {
    const parent = makeTask()
    const child = makeTask({ parentId: parent.id })
    const display = displayWebList([parent, child], { flat: true }, CLOCK)

    expect(visibleOccurrenceCount(display, 'flat')).toBe(2)
  })
})

describe('formatSubtaskDueLabel', () => {
  it('labels the previous local day as Yesterday and delegates every other due', () => {
    const ctx = computeDateContext(CLOCK)
    const otherDues = [
      { dueTime: UTC_TODAY_START_MS },
      { dueTime: UTC_FUTURE_TODAY_MS },
      { dueTime: UTC_TOMORROW_START_MS },
      { dueTime: UTC_TOMORROW_THIRTEEN_MS },
      { dueTime: UTC_YESTERDAY_START_MS - 24 * 60 * 60 * 1000 },
      { dueTime: Date.UTC(2022, 4, 7) },
    ]

    expect(formatSubtaskDueLabel({ dueTime: UTC_YESTERDAY_START_MS }, ctx)).toBe('Yesterday')
    expect(formatSubtaskDueLabel({ dueTime: UTC_YESTERDAY_THIRTEEN_MS }, ctx)).toBe('Yesterday 13:00')
    expect(formatSubtaskDueLabel({}, ctx)).toBe('')
    expect(formatSubtaskDueLabel({ dueTime: null }, ctx)).toBe('')
    expect(map(otherDues, (task) => formatSubtaskDueLabel(task, ctx))).toEqual(
      map(otherDues, (task) => formatTaskListDue(task, ctx)),
    )
  })
})

describe('toSubtaskRows', () => {
  it('stores null for an empty label and follows isOverdue, including a completed child', () => {
    const ctx = computeDateContext(CLOCK)
    const open = makeTask({ title: 'Open', dueTime: UTC_YESTERDAY_START_MS })
    const timed = makeTask({ title: 'Timed', dueTime: UTC_YESTERDAY_THIRTEEN_MS })
    const done = makeTask({ title: 'Done', dueTime: UTC_YESTERDAY_START_MS, status: TaskStatus.completed })
    const blank = makeTask({ title: 'Blank' })
    const pastToday = makeTask({ title: 'Past today', dueTime: UTC_PAST_TODAY_MS })
    const rows = toSubtaskRows([open, timed, done, blank, pastToday], CLOCK)

    expect(map(rows, 'dueLabel')).toEqual([
      'Yesterday',
      'Yesterday 13:00',
      'Yesterday',
      null,
      formatTaskListDue({ dueTime: UTC_PAST_TODAY_MS }, ctx),
    ])
    expect(map(rows, 'overdue')).toEqual([true, true, false, false, true])
    expect(map(rows, 'completed')).toEqual([false, false, true, false, false])
    expect(map(rows, 'taskId')).toEqual([open.id, timed.id, done.id, blank.id, pastToday.id])
  })
})

describe('web-list entry', () => {
  it('exports the forest, the occurrence count, the row mapper, and the due label', () => {
    expect(webList.displayWebList).toBeTypeOf('function')
    expect(webList.visibleOccurrenceCount).toBeTypeOf('function')
    expect(webList.toSubtaskRows).toBeTypeOf('function')
    expect(webList.formatSubtaskDueLabel).toBeTypeOf('function')
    expect(get(webList, 'BLOCKED_UPDATE_KEYS')).toBeUndefined()
    expect(get(webList, 'taskFieldPatch')).toBeUndefined()
    expect(get(webList, 'VISIBLE_CHILD_STATUSES')).toBeUndefined()
    expect(get(webList, 'placeWebList')).toBeUndefined()
  })
})
