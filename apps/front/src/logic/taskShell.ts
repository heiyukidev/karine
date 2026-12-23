import { concat, filter, get, includes, keys, trim } from 'lodash'
import { computeDateContext, formatDuePropertyRow } from '@karine/task-logic/pipeline'
import type { TasksFrame } from '@karine/task-logic/tasks-frame'
import { resolveTaskListSurface } from '@/logic/taskListSurface'

export const SHELL_ROUTES = {
  'org-home': 'Home',
  'org-habits': 'Habits',
} as const

export type ShellHeadingPlace = 'column' | 'phone-bar'

export type ShellHeading = { show: true; noun: string } | { show: false }

export type ShellHeadingInput = {
  routeName?: string
  place: ShellHeadingPlace
  wide: boolean
  tagName?: string
  teamName?: string
}

export type AddFieldChrome = {
  border: 'quiet'
  hint: 'shift-enter' | 'off'
  chipLabel: string | null
}

export type RailIcon = 'tasks' | 'habits' | 'settings'

export type IconRailEntry = {
  key: string
  routeName: string
  title: string
  icon: RailIcon
  activeRouteNames: readonly string[]
}

export type IconRail = {
  mark: { src: '/img/logo-small.png'; alt: 'Karine' }
  entries: readonly IconRailEntry[]
}

const shellRouteNames = (noun: string): string[] =>
  filter(keys(SHELL_ROUTES), (routeName) => get(SHELL_ROUTES, routeName) === noun)

const COLUMN_SILENT_ROUTES = shellRouteNames('Home')

// SHELL_ROUTES owns org-home. This array is the rest of the tasks rail SideBar highlights.
const TASK_ROUTE_NAMES = [
  'tasks',
  'edit-task',
  'org-tasks-inbox',
  'org-tasks-shared-inbox',
  'org-tasks-today',
  'org-tasks-next-seven-days',
  'org-tasks-archived',
  'org-tasks-completed',
  'org-tasks-tag',
  'org-tasks-inbox-edit-task',
  'org-tasks-shared-inbox-edit-task',
  'org-tasks-today-edit-task',
  'org-tasks-next-seven-days-edit-task',
  'org-tasks-archived-edit-task',
  'org-tasks-completed-edit-task',
  'org-tasks-tag-edit-task',
  'dashboard',
  'dashboard-edit-task',
  'tags',
  'edit-tag',
]

const PROFILE_ROUTE_NAMES = [
  'settings-account',
  'settings-contacts',
  'integrations',
  'settings-teams',
  'settings-mcp',
  'settings-dashboards',
  'settings-dashboard-create',
  'settings-dashboard-edit',
  'notifications',
]

// Names of Settings pages. Checked before a list title, so the phone bar does not
// show the Inbox list.
const SETTINGS_PAGE_NOUNS: Record<string, string> = {
  'settings-account': 'Account',
  'settings-contacts': 'Contacts',
  integrations: 'Integrations',
  'settings-teams': 'Lists',
  'settings-mcp': 'MCP',
  'settings-dashboards': 'Filters',
  'settings-dashboard-create': 'Filters',
  'settings-dashboard-edit': 'Filters',
  notifications: 'Notifications',
}

const RAIL_ENTRIES: readonly IconRailEntry[] = [
  {
    key: 'tasks',
    routeName: 'org-tasks-inbox',
    title: 'Tasks',
    icon: 'tasks',
    activeRouteNames: concat(shellRouteNames('Home'), TASK_ROUTE_NAMES),
  },
  {
    key: 'habits',
    routeName: 'org-habits',
    title: 'Habits',
    icon: 'habits',
    activeRouteNames: shellRouteNames('Habits'),
  },
  {
    key: 'profile',
    routeName: 'integrations',
    title: 'Settings',
    icon: 'settings',
    activeRouteNames: PROFILE_ROUTE_NAMES,
  },
]

const RAIL_MARK = { src: '/img/logo-small.png', alt: 'Karine' } as const

const presentName = (value: unknown): string | undefined => {
  const text = trim(value == null ? '' : String(value))
  return text ? text : undefined
}

const showsHeading = (routeName: string | undefined, place: ShellHeadingPlace, wide: boolean): boolean => {
  if (place === 'phone-bar') return !wide
  return wide && !includes(COLUMN_SILENT_ROUTES, routeName)
}

const headingNoun = (input: ShellHeadingInput): string => {
  const routeName = get(input, 'routeName') as string | undefined
  const shellNoun = presentName(get(SHELL_ROUTES, routeName ?? ''))
  if (shellNoun) return shellNoun
  const settingsNoun = presentName(get(SETTINGS_PAGE_NOUNS, routeName ?? ''))
  if (settingsNoun) return settingsNoun
  const surfaceTitle = presentName(get(resolveTaskListSurface(routeName), 'title'))
  if (surfaceTitle) return surfaceTitle
  const tagName = presentName(get(input, 'tagName'))
  if (tagName) return tagName
  const teamName = presentName(get(input, 'teamName'))
  if (teamName) return teamName
  return 'Tasks'
}

export function shellHeading(input: ShellHeadingInput): ShellHeading {
  const place = get(input, 'place') as ShellHeadingPlace
  const wide = get(input, 'wide') === true
  const routeName = get(input, 'routeName') as string | undefined
  if (!showsHeading(routeName, place, wide)) return { show: false }
  return { show: true, noun: headingNoun(input) }
}

export function listColumnWidth(input: { wide: boolean; frame: TasksFrame }): 'fill' | 'content' {
  const wide = get(input, 'wide') === true
  const column = get(input, ['frame', 'column'])
  const taskDocked = wide && get(column, 'kind') === 'detail' && get(column, 'placement') === 'column'
  return taskDocked ? 'content' : 'fill'
}

export function addFieldChrome(input: {
  wide: boolean
  descriptionOpen: boolean
  dueTimeMs?: number | null
  clock: { nowMs: number; timezone: string }
}): AddFieldChrome {
  const wide = get(input, 'wide') === true
  const descriptionOpen = get(input, 'descriptionOpen') === true
  const dueTimeMs = get(input, 'dueTimeMs') as number | null | undefined
  const hint = wide && !descriptionOpen ? 'shift-enter' : 'off'
  const chipLabel = dueTimeMs == null ? null : formatDuePropertyRow(dueTimeMs, computeDateContext(get(input, 'clock')))
  return { border: 'quiet', hint, chipLabel }
}

export function readIconRail(): IconRail {
  return { mark: RAIL_MARK, entries: RAIL_ENTRIES }
}
