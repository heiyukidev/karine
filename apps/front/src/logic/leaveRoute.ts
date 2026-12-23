import type { ManageSaveLeaveIntent } from '@karine/task-logic/manage-save-chrome'
import type { TasksDrawerLeaveIntent } from '@karine/task-logic/tasks-drawer-chrome'

export type LeaveIntent = ManageSaveLeaveIntent | TasksDrawerLeaveIntent

export type LeaveLocation =
  | { name: 'org-tasks-today'; params: { orgId: string } }
  | { name: 'org-tasks-inbox'; params: { orgId: string } }
  | { name: 'tasks'; params: { teamId: string } }
  | { name: 'org-tasks-tag'; params: { orgId: string; tagId: string } }
  | { name: 'dashboard'; params: { orgId: string }; query: { filterId: string } }

export type LeaveRouter = { push: (location: LeaveLocation) => unknown }

const locationFor = (intent: LeaveIntent): LeaveLocation => {
  switch (intent.kind) {
    case 'today':
      return { name: 'org-tasks-today', params: { orgId: intent.orgId } }
    case 'inbox':
      return { name: 'org-tasks-inbox', params: { orgId: intent.orgId } }
    case 'list':
      return { name: 'tasks', params: { teamId: intent.teamId } }
    case 'tag':
      return { name: 'org-tasks-tag', params: { orgId: intent.orgId, tagId: intent.tagId } }
    case 'filter':
      return { name: 'dashboard', params: { orgId: intent.orgId }, query: { filterId: intent.filterId } }
    default: {
      const unreachable: never = intent
      return unreachable
    }
  }
}

/** Maps every chrome's leave intent onto vue-router: `navigate: leaveRoute(router)`. */
export const leaveRoute =
  (router: LeaveRouter) =>
  (intent: LeaveIntent): void => {
    void router.push(locationFor(intent))
  }
