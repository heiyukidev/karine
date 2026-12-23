import { get, includes } from 'lodash'
import {
  bindTaskListSurface,
  type BoundTaskListSurface,
  type TaskListDataSource,
  type TaskListKind,
  type TaskListView,
} from '@karine/task-logic/pipeline'
import { TaskStatus } from '@karine/types'
import type { TaskListContext } from './routes'

export type TaskListQueryArgs = {
  orgId?: string
  teamIds?: string[]
  status?: TaskStatus
  tagIds?: string[]
  skipDueDateFilter?: boolean
}

export type { TaskListDataSource, TaskListView }

export type TaskListSurface = BoundTaskListSurface<TaskListQueryArgs | 'skip'>

export type ResolveTaskListSurfaceInput = {
  context: TaskListContext
  orgId: string
  dashboardTeamIds?: string[]
}

const MOBILE_KINDS: readonly TaskListKind[] = [
  'today',
  'next7Days',
  'archived',
  'completed',
  'sharedInbox',
  'tag',
  'dashboard',
  'team',
]

function mobileQuery(kind: TaskListKind, input: ResolveTaskListSurfaceInput): TaskListQueryArgs | 'skip' {
  const orgId = get(input, 'orgId')
  const dashboardTeamIds = get(input, 'dashboardTeamIds')
  const context = get(input, 'context')

  if (kind === 'today' || kind === 'next7Days') {
    return { orgId, status: TaskStatus.active }
  }
  if (kind === 'archived') {
    return { orgId, status: TaskStatus.archived }
  }
  if (kind === 'completed') {
    return { orgId, status: TaskStatus.completed }
  }
  if (kind === 'sharedInbox') {
    return { status: TaskStatus.active }
  }
  if (kind === 'tag') {
    const tagId = get(context, 'tagId') ?? ''
    return {
      orgId,
      status: TaskStatus.active,
      tagIds: tagId ? [tagId] : undefined,
    }
  }
  if (kind === 'dashboard') {
    return { orgId, status: TaskStatus.active, teamIds: dashboardTeamIds }
  }
  if (kind === 'team') {
    const teamId = get(context, 'teamId') ?? ''
    return teamId ? { teamIds: [teamId], status: TaskStatus.active } : 'skip'
  }
  return 'skip'
}

export function resolveTaskListSurface(input: ResolveTaskListSurfaceInput): TaskListSurface {
  const type = get(input, ['context', 'type']) as TaskListKind | undefined
  if (!type || !includes(MOBILE_KINDS, type)) {
    throw new Error(`Unresolved Task-list surface: ${type}`)
  }

  return bindTaskListSurface(type, 'mobile', () => mobileQuery(type, input))
}
