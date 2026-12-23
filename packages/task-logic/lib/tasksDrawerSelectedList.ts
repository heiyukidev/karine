import { clone, get, isEqual, map } from 'lodash'

export type TasksDrawerPlanningId = 'sharedInbox' | 'today' | 'next7Days' | 'catchUp' | 'habits'

export type TasksDrawerListContext =
  | { type: 'team'; teamId: string }
  | { type: 'today' }
  | { type: 'next7Days' }
  | { type: 'sharedInbox' }
  | { type: 'completed' }
  | { type: 'archived' }
  | { type: 'tag'; tagId: string }
  | { type: 'dashboard'; filterId: string }

export type TasksDrawerSelectedList = TasksDrawerListContext | { type: 'catchUp' } | { type: 'habits' }

export type TasksDrawerListItem =
  | { type: 'inbox'; teamId: string }
  | { type: 'list'; teamId: string }
  | { type: 'filter'; dashboardId: string }
  | { type: 'tag'; tagId: string }
  | { type: 'planning'; id: TasksDrawerPlanningId }
  | { type: 'archive' }
  | { type: 'completed' }

export type TasksDrawerDeletedRow =
  | { type: 'list'; teamId: string }
  | { type: 'filter'; dashboardId: string }
  | { type: 'tag'; tagId: string }

export type TasksDrawerDeleteLeave = { kind: 'today' } | { kind: 'inbox'; teamId: string }

export type TasksDrawerLeaveIntent = { kind: 'today'; orgId: string } | { kind: 'inbox'; orgId: string; teamId: string }

const itemAsSelected = (item: TasksDrawerListItem): TasksDrawerSelectedList => {
  if (item.type === 'inbox' || item.type === 'list') {
    return { type: 'team', teamId: get(item, 'teamId') }
  }
  if (item.type === 'filter') {
    return { type: 'dashboard', filterId: get(item, 'dashboardId') }
  }
  if (item.type === 'tag') {
    return { type: 'tag', tagId: get(item, 'tagId') }
  }
  if (item.type === 'planning') {
    const id = get(item, 'id')
    if (id === 'catchUp') return { type: 'catchUp' }
    if (id === 'habits') return { type: 'habits' }
    return { type: id }
  }
  if (item.type === 'archive') {
    return { type: 'archived' }
  }
  return { type: 'completed' }
}

export const isTasksDrawerSelectedList = (
  selected: TasksDrawerSelectedList | null,
  item: TasksDrawerListItem,
): boolean => {
  if (!selected) return false
  return isEqual(selected, itemAsSelected(item))
}

export const resolveTasksDrawerDeleteLeave = (
  selected: TasksDrawerSelectedList | null,
  deleted: TasksDrawerDeletedRow,
  inboxTeamId?: string | null,
): TasksDrawerDeleteLeave | null => {
  if (!isTasksDrawerSelectedList(selected, deleted)) return null
  if (get(deleted, 'type') === 'list') {
    if (!inboxTeamId) return null
    return { kind: 'inbox', teamId: inboxTeamId }
  }
  return { kind: 'today' }
}

export type TasksDrawerDeleteConfirmButton = {
  text: string
  style: 'cancel' | 'destructive'
}

export type TasksDrawerDeletePlan = {
  title: string
  message: string
  buttons: TasksDrawerDeleteConfirmButton[]
  leave: TasksDrawerDeleteLeave | null
}

const DELETE_CONFIRM_BUTTONS: TasksDrawerDeleteConfirmButton[] = [
  { text: 'Cancel', style: 'cancel' },
  { text: 'Delete', style: 'destructive' },
]

const DELETE_CONFIRM_CHROME = {
  list: {
    title: 'Delete List',
    message: 'Are you sure you want to delete this list? This action cannot be undone.',
  },
  filter: {
    title: 'Delete Filter',
    message: 'Are you sure you want to delete this filter? This action cannot be undone.',
  },
  tag: {
    title: 'Delete Tag',
    message: 'Are you sure you want to delete this tag? This action cannot be undone.',
  },
} as const

export const planTasksDrawerDelete = ({
  deleted,
  selected,
  inboxTeamId,
}: {
  deleted: TasksDrawerDeletedRow
  selected?: TasksDrawerSelectedList | null
  inboxTeamId?: string | null
}): TasksDrawerDeletePlan => {
  const chrome = get(DELETE_CONFIRM_CHROME, get(deleted, 'type'))
  return {
    title: get(chrome, 'title'),
    message: get(chrome, 'message'),
    buttons: map(DELETE_CONFIRM_BUTTONS, (button) => clone(button)),
    leave: resolveTasksDrawerDeleteLeave(selected ?? null, deleted, inboxTeamId),
  }
}

export const tasksDrawerLeaveIntent = (leave: TasksDrawerDeleteLeave, orgId: string): TasksDrawerLeaveIntent =>
  leave.kind === 'today' ? { kind: 'today', orgId } : { kind: 'inbox', orgId, teamId: leave.teamId }
