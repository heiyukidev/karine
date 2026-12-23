import { TaskStatus } from '@karine/types'

/** Filters a smart-list route sets itself; the URL cannot change them there. */
export type RouteFilterPreset = { status?: TaskStatus; datePresetKey?: string; tagIds?: string[] }

const PRESET_BY_ROUTE: Record<string, Omit<RouteFilterPreset, 'tagIds'>> = {
  'org-tasks-today': { datePresetKey: 'today' },
  'org-tasks-next-seven-days': { datePresetKey: 'week' },
  'org-tasks-completed': { status: TaskStatus.completed },
  'org-tasks-archived': { status: TaskStatus.archived },
}

export function routeFilterPreset(routeName: string, tagIdParam?: string): RouteFilterPreset {
  const listRoute = routeName.replace(/-edit-task$/, '')
  if (listRoute === 'org-tasks-tag') return tagIdParam ? { tagIds: [tagIdParam] } : {}
  return { ...PRESET_BY_ROUTE[listRoute] }
}

export type TasksFilterState = {
  priorities: readonly string[]
  tagIds: readonly string[]
  noTags: boolean
  datePresetKey: string
  status: TaskStatus
}

/** Which Navbar filters the user can change here, and whether any filter they set is active. */
export function tasksFilterChrome(state: TasksFilterState, preset: RouteFilterPreset) {
  const showTagFilter = !preset.tagIds?.length
  const showDateFilter = !preset.datePresetKey
  const statusChip = !preset.status && state.status !== TaskStatus.active ? state.status : null
  const hasUserFilter =
    state.priorities.length > 0 ||
    (showTagFilter && (state.tagIds.length > 0 || state.noTags)) ||
    (showDateFilter && state.datePresetKey !== '') ||
    statusChip !== null
  return { showTagFilter, showDateFilter, statusChip, hasUserFilter }
}
