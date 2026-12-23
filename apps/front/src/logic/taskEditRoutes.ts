import { find } from 'lodash'

export const ORG_TASK_LIST_ROUTE_NAMES = [
  'org-tasks-inbox',
  'org-tasks-shared-inbox',
  'org-tasks-today',
  'org-tasks-next-seven-days',
  'org-tasks-archived',
  'org-tasks-completed',
  'org-tasks-tag',
] as const

export const ORG_TASK_EDIT_ROUTE_BY_LIST_ROUTE: Record<string, string> = {
  'org-tasks-inbox': 'org-tasks-inbox-edit-task',
  'org-tasks-shared-inbox': 'org-tasks-shared-inbox-edit-task',
  'org-tasks-today': 'org-tasks-today-edit-task',
  'org-tasks-next-seven-days': 'org-tasks-next-seven-days-edit-task',
  'org-tasks-archived': 'org-tasks-archived-edit-task',
  'org-tasks-completed': 'org-tasks-completed-edit-task',
  'org-tasks-tag': 'org-tasks-tag-edit-task',
}

export const ORG_TASK_LIST_ROUTE_BY_EDIT_ROUTE: Record<string, string> = {
  'org-tasks-inbox-edit-task': 'org-tasks-inbox',
  'org-tasks-shared-inbox-edit-task': 'org-tasks-shared-inbox',
  'org-tasks-today-edit-task': 'org-tasks-today',
  'org-tasks-next-seven-days-edit-task': 'org-tasks-next-seven-days',
  'org-tasks-archived-edit-task': 'org-tasks-archived',
  'org-tasks-completed-edit-task': 'org-tasks-completed',
  'org-tasks-tag-edit-task': 'org-tasks-tag',
}

export const DEFAULT_ORG_TASK_EDIT_ROUTE = 'org-tasks-inbox-edit-task'
export const DEFAULT_ORG_TASK_LIST_ROUTE = 'org-tasks-inbox'

/**
 * Where a link from before the Board was removed lands (KRN-4): a Board link that opened a Task (`?task=<id>`) opens
 * that Task's edit; any other lands on the Org's Home.
 */
export const oldBoardLinkLocation = (
  orgId: string,
  taskQuery: unknown,
): CreatedTaskComposerLocation | { path: string } => {
  const taskId = Array.isArray(taskQuery) ? taskQuery[0] : taskQuery
  if (typeof taskId === 'string' && taskId.trim() !== '') {
    return { name: DEFAULT_ORG_TASK_EDIT_ROUTE, params: { orgId, taskId: taskId.trim() } }
  }
  return { path: `/org/${orgId}/home` }
}

type TeamOrgLookup = {
  _id?: string
  id?: string
  orgId: string
}

export const isOrgTaskListRoute = (routeName?: string): boolean =>
  !!routeName && (ORG_TASK_LIST_ROUTE_NAMES as readonly string[]).includes(routeName)

export const isOrgTaskRoute = (routeName?: string): boolean =>
  typeof routeName === 'string' && routeName.startsWith('org-tasks-')

export const resolveOrgTaskEditRouteName = (currentRouteName?: string): string => {
  if (!currentRouteName) return DEFAULT_ORG_TASK_EDIT_ROUTE

  const editRouteFromList = ORG_TASK_EDIT_ROUTE_BY_LIST_ROUTE[currentRouteName]
  if (editRouteFromList) return editRouteFromList

  if (currentRouteName.endsWith('-edit-task')) return currentRouteName

  return DEFAULT_ORG_TASK_EDIT_ROUTE
}

export const resolveOrgTaskListRouteName = (currentRouteName?: string): string => {
  if (!currentRouteName) return DEFAULT_ORG_TASK_LIST_ROUTE

  const listRouteFromEdit = ORG_TASK_LIST_ROUTE_BY_EDIT_ROUTE[currentRouteName]
  if (listRouteFromEdit) return listRouteFromEdit

  if (isOrgTaskListRoute(currentRouteName)) return currentRouteName

  return DEFAULT_ORG_TASK_LIST_ROUTE
}

export type CreatedTaskComposerLocation = {
  name: string
  params: Record<string, string>
}

export const createdTaskComposerLocation = ({
  orgId,
  taskId,
  routeName,
  teamId,
  tagId,
}: {
  orgId: string
  taskId: string
  routeName?: string
  teamId?: string
  tagId?: string
}): CreatedTaskComposerLocation => {
  if (routeName === 'dashboard' || routeName === 'dashboard-edit-task') {
    return { name: 'dashboard-edit-task', params: { orgId, taskId } }
  }

  if (isOrgTaskRoute(routeName)) {
    const params: Record<string, string> = { orgId, taskId }
    if (tagId) params.tagId = tagId
    return { name: resolveOrgTaskEditRouteName(routeName), params }
  }

  if (teamId) {
    return { name: 'edit-task', params: { orgId, teamId, taskId } }
  }

  return { name: DEFAULT_ORG_TASK_EDIT_ROUTE, params: { orgId, taskId } }
}

export const resolveOrgId = (options: {
  routeOrgId?: string
  routeTeamId?: string
  taskTeamId?: string
  teams: TeamOrgLookup[]
}): string | undefined => {
  const { routeOrgId, routeTeamId, taskTeamId, teams } = options

  if (routeOrgId) return routeOrgId

  const teamId = routeTeamId || taskTeamId
  if (!teamId) return undefined

  const team = find(teams, (entry) => entry._id === teamId || entry.id === teamId)
  return team?.orgId
}
