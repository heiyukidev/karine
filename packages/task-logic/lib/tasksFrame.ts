import {
  compact,
  filter,
  find,
  flatMap,
  get,
  includes,
  isArray,
  isPlainObject,
  map,
  sumBy,
  trim,
  uniq,
  uniqBy,
  countBy,
} from 'lodash'
import type { Task } from '@karine/types'
import { occurrenceWriteArgs } from '@karine/types/series'
import { resolveTaskListPipelineConfig, resolveTaskListSurface, type TaskListKind } from './taskListSurface'
import { displayWebList, visibleOccurrenceCount } from './webList'

export const DETAIL_READING_ORDER = ['priority', 'due', 'repeat', 'title', 'description', 'tags', 'list'] as const

export type DetailSectionId = (typeof DETAIL_READING_ORDER)[number]

export type NavMarker = { kind: 'icon'; icon: string } | { kind: 'tag'; color: string }

export type NavBadge = { kind: 'none' } | { kind: 'count'; count: number }

export type NavMenu =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'add-task'
      readonly teamId: string
      readonly triggerLabel: 'Open Inbox actions' | 'Open Today actions' | 'Open Next 7 days actions'
    }
  | { readonly kind: 'list'; readonly teamId: string; readonly triggerLabel: 'Open list actions' }
  | { readonly kind: 'filter'; readonly filterId: string; readonly triggerLabel: 'Open filter actions' }
  | { readonly kind: 'tag'; readonly tagId: string; readonly triggerLabel: 'Open tag actions' }

export type TasksNavTarget =
  | { kind: 'home' }
  | { kind: 'inbox' }
  | { kind: 'shared-inbox' }
  | { kind: 'today' }
  | { kind: 'next-7-days' }
  | { kind: 'archive' }
  | { kind: 'completed' }
  | { kind: 'list'; teamId: string }
  | { kind: 'tag'; tagId: string }
  | { kind: 'filter'; filterId: string }
  | { kind: 'none' }

type NoneMenu = Extract<NavMenu, { kind: 'none' }>
type AddTaskMenu = Extract<NavMenu, { kind: 'add-task' }>
type ListMenu = Extract<NavMenu, { kind: 'list' }>
type FilterMenu = Extract<NavMenu, { kind: 'filter' }>
type TagMenu = Extract<NavMenu, { kind: 'tag' }>

type NavRowBase = {
  readonly key: string
  readonly label: string
  readonly marker: NavMarker
  readonly badge: NavBadge
  readonly selected: boolean
}

export type TasksNavRow =
  | (NavRowBase & {
      readonly target:
        | { readonly kind: 'home' }
        | { readonly kind: 'shared-inbox' }
        | { readonly kind: 'archive' }
        | { readonly kind: 'completed' }
        | { readonly kind: 'none' }
      readonly menu: NoneMenu
      readonly enabled: boolean
    })
  | (NavRowBase & {
      readonly target:
        | { readonly kind: 'inbox' }
        | { readonly kind: 'today' }
        | { readonly kind: 'next-7-days' }
        | { readonly kind: 'list'; readonly teamId: string }
        | { readonly kind: 'filter'; readonly filterId: string }
        | { readonly kind: 'tag'; readonly tagId: string }
      readonly enabled: false
      readonly menu: NoneMenu
    })
  | (NavRowBase & {
      readonly target: { readonly kind: 'inbox' }
      readonly enabled: true
      readonly menu: NoneMenu | AddTaskMenu
    })
  | (NavRowBase & {
      readonly target: { readonly kind: 'today' }
      readonly enabled: true
      readonly menu: NoneMenu | AddTaskMenu
    })
  | (NavRowBase & {
      readonly target: { readonly kind: 'next-7-days' }
      readonly enabled: true
      readonly menu: NoneMenu | AddTaskMenu
    })
  | (NavRowBase & {
      readonly target: { readonly kind: 'list'; readonly teamId: string }
      readonly enabled: true
      readonly menu: ListMenu
    })
  | (NavRowBase & {
      readonly target: { readonly kind: 'filter'; readonly filterId: string }
      readonly enabled: true
      readonly menu: FilterMenu
    })
  | (NavRowBase & {
      readonly target: { readonly kind: 'tag'; readonly tagId: string }
      readonly enabled: true
      readonly menu: TagMenu
    })

export type TasksNavSectionId = 'start' | 'lists' | 'filters' | 'tags' | 'history'

export type TasksNavSection = {
  id: TasksNavSectionId
  heading: string | null
  create: 'list' | 'filter' | 'tag' | null
  /** The page that manages the section's whole catalog, Archived entries included. */
  manage: 'tags' | null
  rows: readonly TasksNavRow[]
}

export type TasksNavDocument = {
  sections: readonly [TasksNavSection, TasksNavSection, TasksNavSection, TasksNavSection, TasksNavSection]
}

export type NavTeam = {
  id: string
  name: string
  orgId: string
  isDeletable: boolean
  pending: boolean
}

export type NavFilter = {
  id: string
  name: string
  teamIds: readonly string[]
}

export type NavTag = {
  id: string
  title: string
  color: string
}

export type NavCatalog = {
  orgId: string
  inbox: NavTeam | null
  lists: readonly NavTeam[]
  filters: readonly NavFilter[]
  tags: readonly NavTag[]
}

export type TasksNavCensus = {
  todayOccurrenceCount: number
  next7OccurrenceCount: number
  activeBaseCountByTeamId: Readonly<Record<string, number>>
  activeBaseCountByTagId: Readonly<Record<string, number>>
}

export type DetailPlacementColumn = {
  kind: 'detail'
  taskId: string
  placement: 'column'
}

export type DetailPlacementCover = {
  kind: 'detail'
  taskId: string
  placement: 'cover'
}

export type TasksRightColumn = { kind: 'hidden' } | DetailPlacementColumn | DetailPlacementCover

export type TasksFrame = {
  column: TasksRightColumn
  list: 'full' | 'narrow'
}

export type DetailBodyStatus = 'loading' | 'missing' | 'ready'

const NONE_BADGE: NavBadge = { kind: 'none' }
const NONE_MENU: NoneMenu = { kind: 'none' }

const MIXED_LIST_KINDS: readonly TaskListKind[] = [
  'today',
  'next7Days',
  'tag',
  'dashboard',
  'sharedInbox',
  'archived',
  'completed',
]

const NAV_ICON = {
  home: 'home',
  inbox: 'inbox',
  today: 'today',
  next7Days: 'next-7-days',
  sharedInbox: 'shared-inbox',
  list: 'list',
  filter: 'filter',
  archive: 'archive',
  completed: 'completed',
} as const

const readText = (row: Record<string, unknown>, key: string): string => trim(String(get(row, key) ?? ''))

const readId = (row: Record<string, unknown>): string => readText(row, '_id') || readText(row, 'id')

const asRecord = (value: unknown): Record<string, unknown> | null =>
  isPlainObject(value) ? (value as Record<string, unknown>) : null

const countBadge = (count: number): NavBadge => ({ kind: 'count', count })

const baseTaskIdOf = (task: Task): string => get(occurrenceWriteArgs(task.id), 'baseTaskId') || task.id

type OccurrenceKind = 'today' | 'next7Days'

const occurrenceCount = (
  tasks: readonly Task[],
  kind: OccurrenceKind,
  clock: { nowMs: number; timezone: string },
): number => {
  const surface = resolveTaskListSurface(kind, 'web')
  const display = displayWebList(tasks, resolveTaskListPipelineConfig(get(surface, 'pipelineKind')), clock)
  return visibleOccurrenceCount(display, get(surface, 'view'))
}

const tagIdsOf = (task: Task): string[] =>
  uniq(compact(map(get(task, 'tagIds') ?? [], (tagId) => trim(String(tagId ?? '')))))

const teamIdsOf = (row: Record<string, unknown>): string[] => {
  const raw = get(row, 'teamIds')
  return uniq(compact(map(isArray(raw) ? raw : [], (teamId) => trim(String(teamId ?? '')))))
}

const selectedRowKey = (catalog: NavCatalog, target: TasksNavTarget): string | null => {
  switch (target.kind) {
    case 'home':
      return 'home'
    case 'inbox':
      return catalog.inbox ? 'inbox' : null
    case 'shared-inbox':
      return 'shared-inbox'
    case 'today':
      return 'today'
    case 'next-7-days':
      return 'next-7-days'
    case 'archive':
      return 'archive'
    case 'completed':
      return 'completed'
    case 'list':
      if (catalog.inbox && target.teamId === catalog.inbox.id) return 'inbox'
      return `list:${target.teamId}`
    case 'tag':
      return `tag:${target.tagId}`
    case 'filter':
      return `filter:${target.filterId}`
    case 'none':
      return null
    default: {
      const unreachable: never = target
      return unreachable
    }
  }
}

const addTaskMenu = (teamId: string, triggerLabel: AddTaskMenu['triggerLabel']): AddTaskMenu => ({
  kind: 'add-task',
  teamId,
  triggerLabel,
})

const listMenu = (teamId: string): ListMenu => ({
  kind: 'list',
  teamId,
  triggerLabel: 'Open list actions',
})

const filterMenu = (filterId: string): FilterMenu => ({
  kind: 'filter',
  filterId,
  triggerLabel: 'Open filter actions',
})

const tagMenu = (tagId: string): TagMenu => ({
  kind: 'tag',
  tagId,
  triggerLabel: 'Open tag actions',
})

const openInboxTeamId = (inbox: NavTeam | null): string | null => {
  if (!inbox || get(inbox, 'pending') === true) return null
  return get(inbox, 'id')
}

const closedNavRow = (
  key: string,
  label: string,
  target: { kind: 'home' } | { kind: 'shared-inbox' } | { kind: 'archive' } | { kind: 'completed' },
  icon: string,
  badge: NavBadge,
  selectedKey: string | null,
): TasksNavRow => ({
  key,
  label,
  target,
  marker: { kind: 'icon', icon },
  badge,
  menu: NONE_MENU,
  selected: selectedKey === key,
  enabled: true,
})

const inboxNavRow = (inbox: NavTeam, badge: NavBadge, selectedKey: string | null): TasksNavRow => {
  const teamId = get(inbox, 'id')
  if (get(inbox, 'pending') === true) {
    return {
      key: 'inbox',
      label: 'Inbox',
      target: { kind: 'inbox' },
      marker: { kind: 'icon', icon: NAV_ICON.inbox },
      badge,
      menu: NONE_MENU,
      selected: selectedKey === 'inbox',
      enabled: false,
    }
  }
  return {
    key: 'inbox',
    label: 'Inbox',
    target: { kind: 'inbox' },
    marker: { kind: 'icon', icon: NAV_ICON.inbox },
    badge,
    menu: addTaskMenu(teamId, 'Open Inbox actions'),
    selected: selectedKey === 'inbox',
    enabled: true,
  }
}

const dateNavRow = (
  key: 'today' | 'next-7-days',
  label: string,
  icon: string,
  badge: NavBadge,
  selectedKey: string | null,
  inbox: NavTeam | null,
): TasksNavRow => {
  const teamId = openInboxTeamId(inbox)
  if (key === 'today') {
    return {
      key,
      label,
      target: { kind: 'today' },
      marker: { kind: 'icon', icon },
      badge,
      menu: teamId ? addTaskMenu(teamId, 'Open Today actions') : NONE_MENU,
      selected: selectedKey === key,
      enabled: true,
    }
  }
  return {
    key,
    label,
    target: { kind: 'next-7-days' },
    marker: { kind: 'icon', icon },
    badge,
    menu: teamId ? addTaskMenu(teamId, 'Open Next 7 days actions') : NONE_MENU,
    selected: selectedKey === key,
    enabled: true,
  }
}

const listNavRow = (team: NavTeam, badge: NavBadge, selectedKey: string | null): TasksNavRow => {
  const teamId = get(team, 'id')
  const key = `list:${teamId}`
  if (get(team, 'pending') === true) {
    return {
      key,
      label: get(team, 'name'),
      target: { kind: 'list', teamId },
      marker: { kind: 'icon', icon: NAV_ICON.list },
      badge,
      menu: NONE_MENU,
      selected: selectedKey === key,
      enabled: false,
    }
  }
  return {
    key,
    label: get(team, 'name'),
    target: { kind: 'list', teamId },
    marker: { kind: 'icon', icon: NAV_ICON.list },
    badge,
    menu: listMenu(teamId),
    selected: selectedKey === key,
    enabled: true,
  }
}

export function parseNavCatalog(input: {
  orgId: string
  teams: readonly unknown[]
  filters: readonly unknown[]
  tags: readonly unknown[]
  pendingTeamIds: readonly string[]
}): NavCatalog {
  const orgId = get(input, 'orgId')
  const pendingTeamIds = get(input, 'pendingTeamIds')
  const teams = compact(
    map(get(input, 'teams'), (raw) => {
      const row = asRecord(raw)
      if (!row) return null
      const id = readId(row)
      const name = readText(row, 'name')
      const teamOrgId = readText(row, 'orgId')
      if (!id || !name || teamOrgId !== orgId) return null
      return {
        id,
        name,
        orgId: teamOrgId,
        isDeletable: get(row, 'isDeletable') !== false,
        pending: includes(pendingTeamIds, id),
      }
    }),
  )
  const inbox = find(teams, (team) => get(team, 'isDeletable') === false) ?? null
  const inboxId = get(inbox, 'id')
  const filters = compact(
    map(get(input, 'filters'), (raw) => {
      const row = asRecord(raw)
      if (!row) return null
      const id = readId(row)
      const name = readText(row, 'name')
      if (!id || !name) return null
      return { id, name, teamIds: teamIdsOf(row) }
    }),
  )
  const tags = compact(
    map(get(input, 'tags'), (raw) => {
      const row = asRecord(raw)
      if (!row) return null
      const id = readId(row)
      const title = readText(row, 'title') || readText(row, 'name')
      if (!id || !title) return null
      return { id, title, color: readText(row, 'color') }
    }),
  )
  return {
    orgId,
    inbox,
    lists: filter(teams, (team) => get(team, 'id') !== inboxId),
    filters,
    tags,
  }
}

export function buildTasksNavCensus(input: {
  tasks: readonly Task[]
  nowMs: number
  timezone: string
}): TasksNavCensus {
  const tasks = get(input, 'tasks')
  const clock = { nowMs: get(input, 'nowMs'), timezone: get(input, 'timezone') }
  const bases = uniqBy(tasks, baseTaskIdOf)
  const tagRows = flatMap(bases, (task) => map(tagIdsOf(task), (tagId) => ({ tagId })))
  return {
    todayOccurrenceCount: occurrenceCount(tasks, 'today', clock),
    next7OccurrenceCount: occurrenceCount(tasks, 'next7Days', clock),
    activeBaseCountByTeamId: countBy(bases, (task) => get(task, 'teamId')),
    activeBaseCountByTagId: countBy(tagRows, 'tagId'),
  }
}

export function buildTasksNavDocument(input: {
  catalog: NavCatalog
  census: TasksNavCensus
  target: TasksNavTarget
}): TasksNavDocument {
  const catalog = get(input, 'catalog')
  const census = get(input, 'census')
  const selectedKey = selectedRowKey(catalog, get(input, 'target'))
  const teamCount = (teamId: string) => get(census, ['activeBaseCountByTeamId', teamId], 0)
  const inbox = get(catalog, 'inbox')
  const startRows = compact([
    closedNavRow('home', 'Home', { kind: 'home' }, NAV_ICON.home, NONE_BADGE, selectedKey),
    inbox ? inboxNavRow(inbox, countBadge(teamCount(get(inbox, 'id'))), selectedKey) : null,
    dateNavRow('today', 'Today', NAV_ICON.today, countBadge(get(census, 'todayOccurrenceCount')), selectedKey, inbox),
    dateNavRow(
      'next-7-days',
      'Next 7 days',
      NAV_ICON.next7Days,
      countBadge(get(census, 'next7OccurrenceCount')),
      selectedKey,
      inbox,
    ),
    closedNavRow(
      'shared-inbox',
      'Shared Inbox',
      { kind: 'shared-inbox' },
      NAV_ICON.sharedInbox,
      NONE_BADGE,
      selectedKey,
    ),
  ])
  const listRows = map(get(catalog, 'lists'), (team) =>
    listNavRow(team, countBadge(teamCount(get(team, 'id'))), selectedKey),
  )
  const filterRows = map(get(catalog, 'filters'), (navFilter): TasksNavRow => {
    const filterId = get(navFilter, 'id')
    const key = `filter:${filterId}`
    return {
      key,
      label: get(navFilter, 'name'),
      target: { kind: 'filter', filterId },
      marker: { kind: 'icon', icon: NAV_ICON.filter },
      badge: countBadge(sumBy(get(navFilter, 'teamIds'), (teamId) => teamCount(teamId))),
      menu: filterMenu(filterId),
      selected: selectedKey === key,
      enabled: true,
    }
  })
  const tagRows = map(get(catalog, 'tags'), (tag): TasksNavRow => {
    const tagId = get(tag, 'id')
    const key = `tag:${tagId}`
    return {
      key,
      label: get(tag, 'title'),
      target: { kind: 'tag', tagId },
      marker: { kind: 'tag', color: get(tag, 'color') },
      badge: countBadge(get(census, ['activeBaseCountByTagId', tagId], 0)),
      menu: tagMenu(tagId),
      selected: selectedKey === key,
      enabled: true,
    }
  })
  const historyRows = [
    closedNavRow('archive', 'Archive', { kind: 'archive' }, NAV_ICON.archive, NONE_BADGE, selectedKey),
    closedNavRow('completed', 'Completed', { kind: 'completed' }, NAV_ICON.completed, NONE_BADGE, selectedKey),
  ]
  const sections: TasksNavDocument['sections'] = [
    { id: 'start', heading: null, create: null, manage: null, rows: startRows },
    { id: 'lists', heading: 'Lists', create: 'list', manage: null, rows: listRows },
    { id: 'filters', heading: 'Filters', create: 'filter', manage: null, rows: filterRows },
    { id: 'tags', heading: 'Tags', create: 'tag', manage: 'tags', rows: tagRows },
    { id: 'history', heading: null, create: null, manage: null, rows: historyRows },
  ]
  return { sections }
}

export function resolveFilterId(queryFilterId: string | undefined, filterIds: readonly string[]): string | null {
  if (queryFilterId && includes(filterIds, queryFilterId)) return queryFilterId
  return get(filterIds, 0) ?? null
}

export function resolveTasksFrame(input: { taskId: string | undefined; wide: boolean }): TasksFrame {
  const taskId = trim(get(input, 'taskId') ?? '')
  const wide = get(input, 'wide') === true
  if (!taskId) return { column: { kind: 'hidden' }, list: 'full' }
  if (!wide) return { column: { kind: 'detail', taskId, placement: 'cover' }, list: 'full' }
  return { column: { kind: 'detail', taskId, placement: 'column' }, list: 'narrow' }
}

export function detailBodyStatus(taskLoading: boolean, task: unknown): DetailBodyStatus {
  if (taskLoading) return 'loading'
  const id = trim(String(get(task, 'id') ?? ''))
  return id ? 'ready' : 'missing'
}

export function taskRowListLabel(input: {
  listKind: TaskListKind
  teamId: string
  teamNameById: Readonly<Record<string, string>>
}): string | null {
  if (!includes(MIXED_LIST_KINDS, get(input, 'listKind'))) return null
  const name = trim(String(get(get(input, 'teamNameById'), get(input, 'teamId')) ?? ''))
  return name || null
}
