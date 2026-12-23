import { assign, flatMap, forEach, get, keyBy, map, sumBy } from 'lodash'
import type { Task } from '@karine/types'
import { TaskStatus } from '@karine/types'
import { computeDateContext, formatSubtaskDueLabel, isOverdue } from './dueScheduling'
import type { TaskListView } from './taskListSurface'
import { processTaskPipeline, sortTasks, type PipelineConfig } from './taskPipeline'

export { formatSubtaskDueLabel }

export type WebListNode<TTask extends Task = Task> = {
  readonly task: TTask
  readonly children: readonly WebListNode<TTask>[]
}

export type WebListBucket<TTask extends Task = Task> = {
  readonly key: string
  readonly label: string
  readonly nodes: readonly WebListNode<TTask>[]
  readonly count: number
  readonly openDefault: boolean
}

export type WebListDisplay<TTask extends Task = Task> = {
  readonly roots: readonly WebListNode<TTask>[]
  readonly buckets: readonly WebListBucket<TTask>[]
  readonly isEmpty: boolean
  readonly rootIdByTaskId: ReadonlyMap<string, string>
}

export type SubtaskRow = {
  readonly taskId: string
  readonly title: string
  readonly completed: boolean
  readonly dueLabel: string | null
  readonly overdue: boolean
}

type MutableNode<TTask extends Task> = {
  task: TTask
  children: MutableNode<TTask>[]
}

// A repeat on the parent walk is a root. Nesting it would not terminate.
const nestingParentId = <TTask extends Task>(task: TTask, byId: Record<string, TTask>): string | undefined => {
  const parentId = get(task, 'parentId') as string | undefined
  if (!parentId || parentId === task.id) return undefined
  const parent = get(byId, parentId) as TTask | undefined
  if (!parent) return undefined
  const seen = new Set<string>([task.id])
  let cursor: TTask | undefined = parent
  while (cursor) {
    if (seen.has(cursor.id)) return undefined
    seen.add(cursor.id)
    const nextId = get(cursor, 'parentId') as string | undefined
    if (!nextId || nextId === cursor.id) return parentId
    const next = get(byId, nextId) as TTask | undefined
    if (!next) return parentId
    cursor = next
  }
  return parentId
}

const forestRootId = <TTask extends Task>(task: TTask, byId: Record<string, TTask>): string => {
  const seen = new Set<string>()
  let current = task
  while (!seen.has(current.id)) {
    seen.add(current.id)
    const parentId = nestingParentId(current, byId)
    if (!parentId) return current.id
    const parent = get(byId, parentId) as TTask | undefined
    if (!parent) return current.id
    current = parent
  }
  return task.id
}

const flattenNodes = <TTask extends Task>(nodes: readonly WebListNode<TTask>[]): WebListNode<TTask>[] =>
  flatMap(nodes, (node) => [node, ...flattenNodes(node.children)])

export function displayWebList<TTask extends Task>(
  tasks: readonly TTask[],
  config: PipelineConfig,
  clock: { nowMs: number; timezone: string },
): WebListDisplay<TTask> {
  const sorted = sortTasks(tasks, config.sort) as TTask[]
  const byId = keyBy(sorted, 'id')
  const nodes = keyBy(
    map(sorted, (task) => ({ task, children: [] as MutableNode<TTask>[] })),
    (node) => node.task.id,
  )
  const placedRoots: MutableNode<TTask>[] = []
  forEach(sorted, (task) => {
    const node = get(nodes, task.id)
    const parentId = nestingParentId(task, byId)
    if (!parentId) {
      placedRoots.push(node)
      return
    }
    get(nodes, parentId).children.push(node)
  })
  const rootIdByTaskId = new Map<string, string>(map(sorted, (task) => [task.id, forestRootId(task, byId)]))
  const nodeById = nodes
  const pipeline = processTaskPipeline(map(placedRoots, 'task'), assign({}, config, { flattenHierarchy: true }), clock)
  const attach = (task: Task) => get(nodeById, task.id) as WebListNode<TTask>
  return {
    roots: map(pipeline.rootTasks, attach),
    buckets: map(pipeline.buckets, (bucket) => {
      const bucketNodes = map(bucket.tasks, attach)
      return {
        key: bucket.key,
        label: bucket.label,
        nodes: bucketNodes,
        count: flattenNodes(bucketNodes).length,
        openDefault: bucket.openDefault,
      }
    }),
    isEmpty: pipeline.isEmpty,
    rootIdByTaskId,
  }
}

export function visibleOccurrenceCount<TTask extends Task>(display: WebListDisplay<TTask>, view: TaskListView): number {
  if (view === 'flat') return flattenNodes(get(display, 'roots')).length
  return sumBy(get(display, 'buckets'), 'count')
}

export function toSubtaskRows(
  tasks: readonly Task[],
  clock: { nowMs: number; timezone: string },
): readonly SubtaskRow[] {
  const ctx = computeDateContext(clock)
  return map(tasks, (task) => {
    const dueLabel = formatSubtaskDueLabel(task, ctx)
    return {
      taskId: task.id,
      title: task.title,
      completed: task.status === TaskStatus.completed,
      dueLabel: dueLabel === '' ? null : dueLabel,
      overdue: isOverdue(task, ctx),
    }
  })
}
