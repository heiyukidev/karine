import { includes, map } from 'lodash'

import { getReviewRoute, getHabitsRoute, getTaskListRoute } from './routes'

export type TasksDrawerPlanningNavId = 'sharedInbox' | 'today' | 'next7Days' | 'catchUp' | 'habits'

export type TasksDrawerPlanningNavRoute =
  | ReturnType<typeof getTaskListRoute>
  | ReturnType<typeof getReviewRoute>
  | ReturnType<typeof getHabitsRoute>

export type TasksDrawerPlanningNavItem = {
  id: TasksDrawerPlanningNavId
  label: string
  route: TasksDrawerPlanningNavRoute
}

export type TasksDrawerPlanningNavigatePlan = {
  method: 'replace' | 'push'
  route: TasksDrawerPlanningNavRoute
}

const PUSH_PLANNING_NAV_IDS: TasksDrawerPlanningNavId[] = ['catchUp', 'habits']

export const buildTasksDrawerPlanningNavItems = (orgId: string): TasksDrawerPlanningNavItem[] =>
  map(
    [
      {
        id: 'sharedInbox' as const,
        label: 'Shared Inbox',
        route: getTaskListRoute(orgId, { type: 'sharedInbox' }),
      },
      {
        id: 'today' as const,
        label: 'Today',
        route: getTaskListRoute(orgId, { type: 'today' }),
      },
      {
        id: 'next7Days' as const,
        label: 'Next 7 days',
        route: getTaskListRoute(orgId, { type: 'next7Days' }),
      },
      {
        id: 'catchUp' as const,
        label: 'Review',
        route: getReviewRoute(orgId),
      },
      {
        id: 'habits' as const,
        label: 'Habits',
        route: getHabitsRoute(orgId),
      },
    ],
    (item) => item,
  )

export const planTasksDrawerPlanningNavigate = (item: TasksDrawerPlanningNavItem): TasksDrawerPlanningNavigatePlan => ({
  method: includes(PUSH_PLANNING_NAV_IDS, item.id) ? 'push' : 'replace',
  route: item.route,
})

export const tasksDrawerNavButtonA11y = (label: string) => ({
  accessibilityRole: 'button' as const,
  accessibilityLabel: label,
})

export const TASKS_DRAWER_MENU_BUTTON_A11Y = tasksDrawerNavButtonA11y('Open menu')
