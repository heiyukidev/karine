import { describe, expect, it } from 'vitest'
import { filter } from 'lodash'
import { isTasksDrawerSelectedList, type TasksDrawerListItem } from '@karine/task-logic/tasks-drawer-chrome'
import { resolveTasksDrawerSelectedList } from './tasksNavLocation'

const INBOX = 'team_inbox'
const LIST_A = 'team_list'
const LIST_B = 'team_other'
const FILTER_A = 'dash_1'
const FILTER_B = 'dash_2'
const TAG_A = 'tag_1'
const TAG_B = 'tag_2'

const resolveArgs = (
  routeName: string,
  extras?: { teamId?: string; filterId?: string; tagId?: string; hasSpecialQuery?: boolean },
) => ({
  routeName,
  teamId: extras?.teamId,
  filterId: extras?.filterId,
  tagId: extras?.tagId,
  hasSpecialQuery: extras?.hasSpecialQuery,
  inboxTeamId: INBOX,
  firstDashboardId: FILTER_A,
})

const drawerRows: TasksDrawerListItem[] = [
  { type: 'inbox', teamId: INBOX },
  { type: 'planning', id: 'sharedInbox' },
  { type: 'planning', id: 'today' },
  { type: 'planning', id: 'next7Days' },
  { type: 'planning', id: 'habits' },
  { type: 'list', teamId: LIST_A },
  { type: 'list', teamId: LIST_B },
  { type: 'filter', dashboardId: FILTER_A },
  { type: 'filter', dashboardId: FILTER_B },
  { type: 'tag', tagId: TAG_A },
  { type: 'tag', tagId: TAG_B },
  { type: 'archive' },
  { type: 'completed' },
]

const matchingRows = (routeName: string, extras?: { teamId?: string; filterId?: string; tagId?: string }) => {
  const selected = resolveTasksDrawerSelectedList(resolveArgs(routeName, extras))
  return filter(drawerRows, (item) => isTasksDrawerSelectedList(selected, item))
}

describe('resolveTasksDrawerSelectedList Inbox vs lists', () => {
  it('selects Inbox on the org inbox route', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('org-tasks-inbox'))

    expect(selected).toEqual({ type: 'team', teamId: INBOX })
    expect(isTasksDrawerSelectedList(selected, { type: 'inbox', teamId: INBOX })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'list', teamId: LIST_A })).toBe(false)
  })

  it('selects Inbox on the inbox edit route', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('org-tasks-inbox-edit-task'))
    expect(isTasksDrawerSelectedList(selected, { type: 'inbox', teamId: INBOX })).toBe(true)
  })

  it('selects Inbox when the team id is inboxTeamId', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('tasks', { teamId: INBOX }))

    expect(selected).toEqual({ type: 'team', teamId: INBOX })
    expect(isTasksDrawerSelectedList(selected, { type: 'inbox', teamId: INBOX })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'list', teamId: LIST_A })).toBe(false)
  })

  it('selects a List without selecting Inbox', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('tasks', { teamId: LIST_A }))

    expect(selected).toEqual({ type: 'team', teamId: LIST_A })
    expect(isTasksDrawerSelectedList(selected, { type: 'list', teamId: LIST_A })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'inbox', teamId: INBOX })).toBe(false)
  })

  it('selects no team row when the team route has a special query', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('tasks', { teamId: LIST_A, hasSpecialQuery: true }))
    expect(selected).toBeNull()
  })
})

describe('resolveTasksDrawerSelectedList empty dashboard filterId', () => {
  it('selects firstDashboardId when the dashboard has no filterId', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('dashboard'))

    expect(selected).toEqual({ type: 'dashboard', filterId: FILTER_A })
    expect(isTasksDrawerSelectedList(selected, { type: 'filter', dashboardId: FILTER_A })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'filter', dashboardId: FILTER_B })).toBe(false)
  })

  it('selects the explicit filterId when present', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('dashboard', { filterId: FILTER_B }))

    expect(selected).toEqual({ type: 'dashboard', filterId: FILTER_B })
    expect(isTasksDrawerSelectedList(selected, { type: 'filter', dashboardId: FILTER_B })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'filter', dashboardId: FILTER_A })).toBe(false)
  })

  it('selects no Filter when filterId is empty and firstDashboardId is missing', () => {
    const selected = resolveTasksDrawerSelectedList({
      routeName: 'dashboard',
      inboxTeamId: INBOX,
      firstDashboardId: null,
    })

    expect(selected).toBeNull()
  })
})

describe('resolveTasksDrawerSelectedList Habits', () => {
  it('selects Habits as drawer focus outside TaskListContext', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('org-habits'))

    expect(selected).toEqual({ type: 'habits' })
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'habits' })).toBe(true)
  })
})

describe('at most one selected row', () => {
  it('selects only Inbox among drawer rows on the inbox route', () => {
    expect(matchingRows('org-tasks-inbox')).toEqual([{ type: 'inbox', teamId: INBOX }])
  })

  it('selects only the matching List on a team tasks route', () => {
    expect(matchingRows('tasks', { teamId: LIST_A })).toEqual([{ type: 'list', teamId: LIST_A }])
  })
})

describe('isTasksDrawerSelectedList planning and chrome rows', () => {
  it('matches Today', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('org-tasks-today'))
    expect(selected).toEqual({ type: 'today' })
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'today' })).toBe(true)
  })

  it('matches Today on the edit route', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('org-tasks-today-edit-task'))
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'today' })).toBe(true)
  })

  it('matches Shared Inbox', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('org-tasks-shared-inbox'))
    expect(selected).toEqual({ type: 'sharedInbox' })
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'sharedInbox' })).toBe(true)
  })

  it('matches Next 7 days', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('org-tasks-next-seven-days'))
    expect(selected).toEqual({ type: 'next7Days' })
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'next7Days' })).toBe(true)
  })

  it('matches Archive', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('org-tasks-archived'))
    expect(selected).toEqual({ type: 'archived' })
    expect(isTasksDrawerSelectedList(selected, { type: 'archive' })).toBe(true)
  })

  it('matches Completed', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('org-tasks-completed'))
    expect(selected).toEqual({ type: 'completed' })
    expect(isTasksDrawerSelectedList(selected, { type: 'completed' })).toBe(true)
  })

  it('matches a Tag without selecting another tag', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs('org-tasks-tag', { tagId: TAG_A }))
    expect(isTasksDrawerSelectedList(selected, { type: 'tag', tagId: TAG_A })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'tag', tagId: TAG_B })).toBe(false)
  })
})
