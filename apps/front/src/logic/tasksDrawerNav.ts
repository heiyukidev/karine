import { map } from 'lodash'

export type TasksDrawerPlanningNavId = 'sharedInbox' | 'today' | 'next7Days' | 'habits'

export type TasksDrawerPlanningNavItem = {
  id: TasksDrawerPlanningNavId
  label: string
  routeName: string
}

export type TasksDrawerPlanningNavigatePlan = {
  name: string
}

export const TASKS_DRAWER_INBOX_ROUTE = 'org-tasks-inbox'
export const TASKS_DRAWER_ARCHIVED_ROUTE = 'org-tasks-archived'
export const TASKS_DRAWER_COMPLETED_ROUTE = 'org-tasks-completed'

export const buildTasksDrawerPlanningNavItems = (): TasksDrawerPlanningNavItem[] =>
  map(
    [
      {
        id: 'sharedInbox' as const,
        label: 'Shared Inbox',
        routeName: 'org-tasks-shared-inbox',
      },
      {
        id: 'today' as const,
        label: 'Today',
        routeName: 'org-tasks-today',
      },
      {
        id: 'next7Days' as const,
        label: 'Next 7 days',
        routeName: 'org-tasks-next-seven-days',
      },
    ],
    (item) => item,
  )

export const planTasksDrawerPlanningNavigate = (item: TasksDrawerPlanningNavItem): TasksDrawerPlanningNavigatePlan => ({
  name: item.routeName,
})
