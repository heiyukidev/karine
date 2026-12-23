import { get } from 'lodash'
import type { RouteLocationRaw } from 'vue-router'
import type { TasksDrawerSelectedList } from '@karine/task-logic/tasks-drawer-chrome'
import type { TasksNavTarget } from '@karine/task-logic/tasks-frame'
import { ORG_TASK_LIST_ROUTE_BY_EDIT_ROUTE } from '@/logic/taskEditRoutes'

export type TasksNavLocationContext = {
  orgId: string
  inboxTeamId?: string | null
}

const TARGET_KIND_BY_LIST_ROUTE: Record<string, TasksNavTarget['kind']> = {
  'org-tasks-inbox': 'inbox',
  'org-tasks-shared-inbox': 'shared-inbox',
  'org-tasks-today': 'today',
  'org-tasks-next-seven-days': 'next-7-days',
  'org-tasks-archived': 'archive',
  'org-tasks-completed': 'completed',
}

const listRouteName = (name: string): string => {
  if (name === 'edit-task') return 'tasks'
  if (name === 'dashboard-edit-task') return 'dashboard'
  return get(ORG_TASK_LIST_ROUTE_BY_EDIT_ROUTE, name, name)
}

export function tasksNavLocation(target: TasksNavTarget, context: TasksNavLocationContext): RouteLocationRaw | null {
  const orgId = context.orgId
  if (!orgId) return null
  switch (target.kind) {
    case 'home':
      return { name: 'org-home', params: { orgId } }
    case 'inbox':
      return { name: 'org-tasks-inbox', params: { orgId } }
    case 'shared-inbox':
      return { name: 'org-tasks-shared-inbox', params: { orgId } }
    case 'today':
      return { name: 'org-tasks-today', params: { orgId } }
    case 'next-7-days':
      return { name: 'org-tasks-next-seven-days', params: { orgId } }
    case 'archive':
      return { name: 'org-tasks-archived', params: { orgId } }
    case 'completed':
      return { name: 'org-tasks-completed', params: { orgId } }
    case 'list':
      if (context.inboxTeamId && target.teamId === context.inboxTeamId) {
        return { name: 'org-tasks-inbox', params: { orgId } }
      }
      return { name: 'tasks', params: { orgId, teamId: target.teamId } }
    case 'tag':
      return { name: 'org-tasks-tag', params: { orgId, tagId: target.tagId } }
    case 'filter':
      return { name: 'dashboard', params: { orgId }, query: { filterId: target.filterId } }
    case 'none':
      return null
    default: {
      const unreachable: never = target
      return unreachable
    }
  }
}

export function tasksNavTargetFromRoute(input: {
  name: unknown
  params: Record<string, unknown>
  query: Record<string, unknown>
}): TasksNavTarget {
  const name = typeof input.name === 'string' ? input.name : ''
  if (name === 'org-home') return { kind: 'home' }
  const listName = listRouteName(name)
  if (listName === 'dashboard') {
    const filterId = String(get(input.query, 'filterId') ?? '')
    return filterId ? { kind: 'filter', filterId } : { kind: 'none' }
  }
  if (listName === 'org-tasks-tag') {
    const tagId = String(get(input.params, 'tagId') ?? '')
    return tagId ? { kind: 'tag', tagId } : { kind: 'none' }
  }
  if (listName === 'tasks') {
    const teamId = String(get(input.params, 'teamId') ?? '')
    return teamId ? { kind: 'list', teamId } : { kind: 'none' }
  }
  const kind = get(TARGET_KIND_BY_LIST_ROUTE, listName)
  if (
    kind === 'inbox' ||
    kind === 'shared-inbox' ||
    kind === 'today' ||
    kind === 'next-7-days' ||
    kind === 'archive' ||
    kind === 'completed'
  ) {
    return { kind }
  }
  return { kind: 'none' }
}

const PLANNING_BY_ROUTE: Record<string, TasksDrawerSelectedList> = {
  'org-tasks-today': { type: 'today' },
  'org-tasks-next-seven-days': { type: 'next7Days' },
  'org-tasks-shared-inbox': { type: 'sharedInbox' },
  'org-tasks-archived': { type: 'archived' },
  'org-tasks-completed': { type: 'completed' },
  'org-habits': { type: 'habits' },
}

export const resolveTasksDrawerSelectedList = ({
  routeName,
  teamId,
  tagId,
  filterId,
  inboxTeamId,
  firstDashboardId,
  hasSpecialQuery,
}: {
  routeName?: string
  teamId?: string
  tagId?: string
  filterId?: string
  inboxTeamId?: string | null
  firstDashboardId?: string | null
  hasSpecialQuery?: boolean
}): TasksDrawerSelectedList | null => {
  if (!routeName) return null
  const listRoute = listRouteName(routeName)

  const planning = get(PLANNING_BY_ROUTE, listRoute)
  if (planning) return planning

  if (listRoute === 'org-tasks-inbox') {
    if (!inboxTeamId) return { type: 'team', teamId: '' }
    return { type: 'team', teamId: inboxTeamId }
  }

  if (listRoute === 'org-tasks-tag') {
    if (!tagId) return null
    return { type: 'tag', tagId }
  }

  if (listRoute === 'dashboard') {
    const resolvedFilterId = filterId || firstDashboardId
    if (!resolvedFilterId) return null
    return { type: 'dashboard', filterId: resolvedFilterId }
  }

  if (listRoute === 'tasks') {
    if (hasSpecialQuery || !teamId) return null
    return { type: 'team', teamId }
  }

  return null
}
