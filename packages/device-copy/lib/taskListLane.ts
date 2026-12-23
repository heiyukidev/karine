import type { BoundTaskListSurface } from '@karine/task-logic/pipeline'
import type { TaskStatus } from '@karine/types'

/** The Convex task-list query a lane reads. `'skip'` means the lane has no live query. */
export type TaskListQueryArgs = {
  orgId?: string
  teamIds?: string[]
  status?: TaskStatus
  tagIds?: string[]
  skipDueDateFilter?: boolean
}

/** A task-list lane bound to its query. The app resolves it from a route. */
export type TaskListSurface = BoundTaskListSurface<TaskListQueryArgs | 'skip'>

/** What the Device copy needs from a lane: where its rows come from and which query covers them. */
export type TaskLane = Pick<TaskListSurface, 'dataSource' | 'query'>
