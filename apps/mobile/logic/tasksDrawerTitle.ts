import { forEach, get, isString } from 'lodash'

export const TASKS_DRAWER_INBOX_TITLE = 'Inbox'
export const TASKS_DRAWER_TASKS_TITLE = 'Tasks'

export type TasksScreenTitleTeam =
  | {
      isDeletable?: boolean
      name?: string
    }
  | null
  | undefined

export type ResolveTasksScreenTitleInput = {
  teamId: string
  team: TasksScreenTitleTeam
  inboxTeamId?: string | null
  teamsLoading?: boolean
}

export type TasksDrawerTitleNavigation = {
  setOptions: (options: { title: string }) => void
  getParent?: () => TasksDrawerTitleNavigation | undefined
  getState?: () => { type?: string } | undefined
}

const MAX_TITLE_NAVIGATION_DEPTH = 8

const isDrawerNavigation = (navigation: TasksDrawerTitleNavigation): boolean =>
  navigation.getState?.()?.type === 'drawer'

export const resolveTasksScreenTitle = ({
  teamId,
  team,
  inboxTeamId,
  teamsLoading,
}: ResolveTasksScreenTitleInput): string => {
  if (!teamId) {
    return TASKS_DRAWER_TASKS_TITLE
  }
  if (inboxTeamId && teamId === inboxTeamId) {
    return TASKS_DRAWER_INBOX_TITLE
  }
  if (get(team, 'isDeletable') === false) {
    return TASKS_DRAWER_INBOX_TITLE
  }
  const name = get(team, 'name')
  if (isString(name) && name !== '') {
    return name
  }
  if (teamsLoading) {
    return TASKS_DRAWER_INBOX_TITLE
  }
  return TASKS_DRAWER_TASKS_TITLE
}

// expo-router swaps the Drawer `id` prop for its context key, so `getParent('tasks-drawer')`
// never resolves. The drawer is found by its navigator type instead.
export const collectTasksDrawerTitleNavigations = (
  navigation: TasksDrawerTitleNavigation,
): TasksDrawerTitleNavigation[] => {
  const navigations: TasksDrawerTitleNavigation[] = [navigation]
  let current = navigation.getParent?.()
  while (current && navigations.length < MAX_TITLE_NAVIGATION_DEPTH) {
    navigations.push(current)
    if (isDrawerNavigation(current)) {
      return navigations
    }
    const parent = current.getParent?.()
    if (parent === current) break
    current = parent
  }
  return [navigation]
}

export const applyTasksDrawerTitle = (title: string, navigation: TasksDrawerTitleNavigation): void => {
  forEach(collectTasksDrawerTitleNavigations(navigation), (nav) => {
    nav.setOptions({ title })
  })
}
