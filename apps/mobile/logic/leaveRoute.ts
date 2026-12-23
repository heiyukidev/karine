import type { ManageSaveLeaveIntent } from '@karine/task-logic/manage-save-chrome'
import type { TasksDrawerLeaveIntent } from '@karine/task-logic/tasks-drawer-chrome'

import { getTaskListRoute } from './routes'

export type LeaveIntent = ManageSaveLeaveIntent | TasksDrawerLeaveIntent

export type LeaveRoute = ReturnType<typeof getTaskListRoute>

export type LeaveRouter = { replace: (route: LeaveRoute) => void }

const routeFor = (intent: LeaveIntent): LeaveRoute => {
  switch (intent.kind) {
    case 'today':
      return getTaskListRoute(intent.orgId, { type: 'today' })
    case 'inbox':
    case 'list':
      return getTaskListRoute(intent.orgId, { type: 'team', teamId: intent.teamId })
    case 'tag':
      return getTaskListRoute(intent.orgId, { type: 'tag', tagId: intent.tagId })
    case 'filter':
      return getTaskListRoute(intent.orgId, { type: 'dashboard', filterId: intent.filterId })
    default: {
      const unreachable: never = intent
      return unreachable
    }
  }
}

/** Maps every chrome's leave intent onto expo-router: `navigate: leaveRoute(router)`. */
export const leaveRoute =
  (router: LeaveRouter) =>
  (intent: LeaveIntent): void =>
    router.replace(routeFor(intent))
