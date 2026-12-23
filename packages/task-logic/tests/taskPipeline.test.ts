import { beforeEach, describe, expect, it } from 'vitest'
import { map, sortBy } from 'lodash'
import type { Task } from '@karine/types'
import { Priority, TaskStatus } from '@karine/types'
import { processTaskPipeline, splitTree } from '../pipeline'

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

describe('splitTree', () => {
  beforeEach(() => {
    counter = 0
  })

  it('flattens hierarchy by default — every task is a root row', () => {
    const root = makeTask()
    const child = makeTask({ parentId: root.id })
    const { rootTasks, childrenMap } = splitTree([root, child])
    expect(sortBy(map(rootTasks, 'id'))).toEqual(sortBy([root.id, child.id]))
    expect(childrenMap.size).toBe(0)
  })

  it('nests by parentId when flattenHierarchy is false', () => {
    const root = makeTask()
    const child = makeTask({ parentId: root.id })
    const { rootTasks, childrenMap } = splitTree([root, child], { flattenHierarchy: false })
    expect(map(rootTasks, 'id')).toEqual([root.id])
    expect(childrenMap.get(root.id)).toEqual([child])
  })
})

describe('processTaskPipeline flattenHierarchy', () => {
  beforeEach(() => {
    counter = 0
  })

  it('includes child tasks in bucket output by default', () => {
    const root = makeTask({ dueTime: undefined })
    const child = makeTask({ parentId: root.id, dueTime: undefined })
    const { rootTasks } = processTaskPipeline([root, child], { flat: true }, { nowMs: 1749988800000, timezone: 'UTC' })
    expect(sortBy(map(rootTasks, 'id'))).toEqual(sortBy([root.id, child.id]))
  })
})
