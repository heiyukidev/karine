import { get } from 'lodash'
import {
  bindTaskListSurface,
  type BoundTaskListSurface,
  type TaskListDataSource,
  type TaskListKind,
  type TaskListView,
} from '@karine/task-logic/pipeline'
import { ORG_TASK_LIST_ROUTE_BY_EDIT_ROUTE } from './taskEditRoutes'

export type TaskListQueryExtras = {
  skipDueDateFilter?: boolean
}

export type { TaskListDataSource, TaskListView }

export type TaskListSurface = BoundTaskListSurface<TaskListQueryExtras>

const TEAM_LIST_ROUTE = 'tasks'

const KIND_BY_LIST_ROUTE: Record<string, TaskListKind> = {
  'org-tasks-today': 'today',
  'org-tasks-next-seven-days': 'next7Days',
  'org-tasks-archived': 'archived',
  'org-tasks-completed': 'completed',
  'org-tasks-inbox': 'inbox',
  'org-tasks-shared-inbox': 'sharedInbox',
  'org-tasks-tag': 'tag',
  [TEAM_LIST_ROUTE]: 'team',
}

const listRouteName = (routeName?: string): string | undefined => {
  if (!routeName) return undefined
  if (routeName === 'edit-task') return TEAM_LIST_ROUTE
  return get(ORG_TASK_LIST_ROUTE_BY_EDIT_ROUTE, routeName, routeName)
}

export function taskListKindForRoute(routeName?: string): TaskListKind {
  if (routeName === 'dashboard' || routeName === 'dashboard-edit-task') return 'dashboard'
  const listRoute = listRouteName(routeName)
  if (!listRoute) return 'allDates'
  return get(KIND_BY_LIST_ROUTE, listRoute, 'allDates')
}

export function resolveTaskListSurface(routeName?: string): TaskListSurface {
  const listRoute = listRouteName(routeName)
  const kind: TaskListKind = listRoute ? get(KIND_BY_LIST_ROUTE, listRoute, 'allDates') : 'allDates'
  return bindTaskListSurface(kind, 'web', (): TaskListQueryExtras => ({}))
}
