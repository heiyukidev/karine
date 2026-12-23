import { compact, get, includes, indexOf } from 'lodash'

import type { TasksDrawerSelectedList } from '@karine/task-logic/tasks-drawer-chrome'

import { resolvedRouteParam } from '@/logic/routeParams'

export type TaskListContext =
  | { type: 'team'; teamId: string }
  | { type: 'today' }
  | { type: 'next7Days' }
  | { type: 'sharedInbox' }
  | { type: 'completed' }
  | { type: 'archived' }
  | { type: 'tag'; tagId: string }
  | { type: 'dashboard'; filterId: string }

export type RouteParseParams = {
  tagId?: string
  teamId?: string
  filterId?: string
}

function pathSegments(pathname: string): string[] {
  return compact(pathname.split('/'))
}

function extractTagIdFromPath(segments: string[]): string | undefined {
  const tasksIdx = indexOf(segments, 'tasks')
  if (tasksIdx < 0) return undefined
  if (get(segments, tasksIdx + 1) !== 'tags') return undefined
  return resolvedRouteParam(get(segments, tasksIdx + 2) as string | undefined) || undefined
}

function extractTeamIdFromPath(segments: string[]): string | undefined {
  const teamsIdx = indexOf(segments, 'teams')
  if (teamsIdx < 0) return undefined
  return resolvedRouteParam(get(segments, teamsIdx + 1) as string | undefined) || undefined
}

export function getTaskListRoute(
  orgId: string,
  context: TaskListContext,
):
  | {
      pathname: '/org/[orgId]/tasks/today'
      params: { orgId: string }
    }
  | {
      pathname: '/org/[orgId]/tasks/next-seven-days'
      params: { orgId: string }
    }
  | {
      pathname: '/org/[orgId]/tasks/archived'
      params: { orgId: string }
    }
  | {
      pathname: '/org/[orgId]/tasks/completed'
      params: { orgId: string }
    }
  | {
      pathname: '/org/[orgId]/tasks/shared-inbox'
      params: { orgId: string }
    }
  | {
      pathname: '/org/[orgId]/tasks/tags/[tagId]'
      params: { orgId: string; tagId: string }
    }
  | {
      pathname: '/org/[orgId]/teams/[teamId]/tasks'
      params: { orgId: string; teamId: string }
    }
  | {
      pathname: '/org/[orgId]/dashboard'
      params: { orgId: string; filterId: string }
    } {
  if (context.type === 'today') {
    return {
      pathname: '/org/[orgId]/tasks/today' as const,
      params: { orgId },
    }
  }
  if (context.type === 'next7Days') {
    return {
      pathname: '/org/[orgId]/tasks/next-seven-days' as const,
      params: { orgId },
    }
  }
  if (context.type === 'archived') {
    return {
      pathname: '/org/[orgId]/tasks/archived' as const,
      params: { orgId },
    }
  }
  if (context.type === 'completed') {
    return {
      pathname: '/org/[orgId]/tasks/completed' as const,
      params: { orgId },
    }
  }
  if (context.type === 'sharedInbox') {
    return {
      pathname: '/org/[orgId]/tasks/shared-inbox' as const,
      params: { orgId },
    }
  }
  if (context.type === 'tag') {
    return {
      pathname: '/org/[orgId]/tasks/tags/[tagId]' as const,
      params: { orgId, tagId: context.tagId },
    }
  }
  if (context.type === 'dashboard') {
    return {
      pathname: '/org/[orgId]/dashboard' as const,
      params: { orgId, filterId: context.filterId },
    }
  }
  return {
    pathname: '/org/[orgId]/teams/[teamId]/tasks' as const,
    params: { orgId, teamId: context.teamId },
  }
}

export function getTaskEditRoute(orgId: string, taskId: string) {
  return {
    pathname: '/org/[orgId]/task/[taskId]' as const,
    params: { orgId, taskId },
  }
}

export function getSettingsRoute(orgId: string) {
  return {
    pathname: '/org/[orgId]/settings' as const,
    params: { orgId },
  }
}

export function getManageListsNewRoute(orgId: string) {
  return {
    pathname: '/org/[orgId]/manage/lists/new' as const,
    params: { orgId },
  }
}

export function getManageListsEditRoute(orgId: string, listId: string) {
  return {
    pathname: '/org/[orgId]/manage/lists/[listId]/edit' as const,
    params: { orgId, listId },
  }
}

export function getManageTagsNewRoute(orgId: string) {
  return {
    pathname: '/org/[orgId]/manage/tags/new' as const,
    params: { orgId },
  }
}

export function getManageTagsEditRoute(orgId: string, tagId: string) {
  return {
    pathname: '/org/[orgId]/manage/tags/[tagId]/edit' as const,
    params: { orgId, tagId },
  }
}

export function getManageFiltersNewRoute(orgId: string) {
  return {
    pathname: '/org/[orgId]/manage/filters/new' as const,
    params: { orgId },
  }
}

export function getManageFiltersEditRoute(orgId: string, filterId: string) {
  return {
    pathname: '/org/[orgId]/manage/filters/[filterId]/edit' as const,
    params: { orgId, filterId },
  }
}

/** The Review screen; `kind` picks the tab it opens on. */
export function getReviewRoute(orgId: string, kind?: string) {
  return {
    pathname: '/org/[orgId]/review' as const,
    params: kind ? { orgId, kind } : { orgId },
  }
}

const REVIEW_PATH = /^\/org\/[^/]+\/review(\/|$)/

export function isReviewPath(pathname: string): boolean {
  return REVIEW_PATH.test(pathname)
}

export function getHabitsRoute(orgId: string) {
  return {
    pathname: '/org/[orgId]/habits' as const,
    params: { orgId },
  }
}

export function isHabitsPath(pathname: string): boolean {
  return includes(pathname, '/habits')
}

export function parseCurrentContext(pathname: string, params?: RouteParseParams): TaskListContext | null {
  if (includes(pathname, '/tasks/today')) {
    return { type: 'today' }
  }
  if (includes(pathname, '/tasks/next-seven-days')) {
    return { type: 'next7Days' }
  }
  if (includes(pathname, '/tasks/archived')) {
    return { type: 'archived' }
  }
  if (includes(pathname, '/tasks/completed')) {
    return { type: 'completed' }
  }
  if (includes(pathname, '/tasks/shared-inbox')) {
    return { type: 'sharedInbox' }
  }
  if (includes(pathname, '/tasks/tags/')) {
    const segments = pathSegments(pathname)
    const tagId = resolvedRouteParam(params?.tagId) || extractTagIdFromPath(segments) || ''
    if (!tagId) return null
    return { type: 'tag', tagId }
  }
  if (includes(pathname, '/teams/')) {
    const segments = pathSegments(pathname)
    const teamId = resolvedRouteParam(params?.teamId) || extractTeamIdFromPath(segments) || ''
    if (!teamId) return null
    return { type: 'team', teamId }
  }
  if (includes(pathname, '/dashboard')) {
    const filterId = resolvedRouteParam(params?.filterId)
    return { type: 'dashboard', filterId }
  }
  return null
}

export const resolveTasksDrawerSelectedList = ({
  pathname,
  params,
  firstDashboardId,
}: {
  pathname: string
  params?: RouteParseParams
  inboxTeamId?: string | null
  firstDashboardId?: string | null
}): TasksDrawerSelectedList | null => {
  if (isReviewPath(pathname)) {
    return { type: 'catchUp' }
  }
  if (isHabitsPath(pathname)) {
    return { type: 'habits' }
  }

  const context = parseCurrentContext(pathname, params)
  if (!context) return null
  if (context.type === 'dashboard' && !get(context, 'filterId')) {
    if (!firstDashboardId) return null
    return { type: 'dashboard', filterId: firstDashboardId }
  }
  return context
}
