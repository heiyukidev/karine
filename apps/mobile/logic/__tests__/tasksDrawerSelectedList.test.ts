import { describe, expect, it } from 'vitest'
import { filter, map } from 'lodash'
import { isTasksDrawerSelectedList, type TasksDrawerListItem } from '@karine/task-logic/tasks-drawer-chrome'
import { resolveTasksDrawerSelectedList } from '../routes'

const ORG = 'org_1'
const INBOX = 'team_inbox'
const LIST_A = 'team_list'
const LIST_B = 'team_other'
const FILTER_A = 'dash_1'
const FILTER_B = 'dash_2'
const TAG_A = 'tag_1'
const TAG_B = 'tag_2'

const resolveArgs = (pathname: string, params?: { teamId?: string; filterId?: string; tagId?: string }) => ({
  pathname,
  params,
  inboxTeamId: INBOX,
  firstDashboardId: FILTER_A,
})

const drawerRows: TasksDrawerListItem[] = [
  { type: 'inbox', teamId: INBOX },
  { type: 'planning', id: 'sharedInbox' },
  { type: 'planning', id: 'today' },
  { type: 'planning', id: 'next7Days' },
  { type: 'planning', id: 'catchUp' },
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

const matchingRows = (pathname: string, params?: { teamId?: string; filterId?: string; tagId?: string }) => {
  const selected = resolveTasksDrawerSelectedList(resolveArgs(pathname, params))
  return filter(drawerRows, (item) => isTasksDrawerSelectedList(selected, item))
}

describe('resolveTasksDrawerSelectedList Inbox vs lists', () => {
  it('selects Inbox when the team id is inboxTeamId', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/teams/${INBOX}/tasks`, { teamId: INBOX }))

    expect(selected).toEqual({ type: 'team', teamId: INBOX })
    expect(isTasksDrawerSelectedList(selected, { type: 'inbox', teamId: INBOX })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'list', teamId: LIST_A })).toBe(false)
  })

  it('selects a List without selecting Inbox', () => {
    const selected = resolveTasksDrawerSelectedList(
      resolveArgs(`/org/${ORG}/teams/${LIST_A}/tasks`, { teamId: LIST_A }),
    )

    expect(selected).toEqual({ type: 'team', teamId: LIST_A })
    expect(isTasksDrawerSelectedList(selected, { type: 'list', teamId: LIST_A })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'inbox', teamId: INBOX })).toBe(false)
  })
})

describe('resolveTasksDrawerSelectedList empty dashboard filterId', () => {
  it('selects firstDashboardId when parse yields an empty filterId', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/dashboard`))

    expect(selected).toEqual({ type: 'dashboard', filterId: FILTER_A })
    expect(isTasksDrawerSelectedList(selected, { type: 'filter', dashboardId: FILTER_A })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'filter', dashboardId: FILTER_B })).toBe(false)
  })

  it('selects the explicit filterId when present', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/dashboard`, { filterId: FILTER_B }))

    expect(selected).toEqual({ type: 'dashboard', filterId: FILTER_B })
    expect(isTasksDrawerSelectedList(selected, { type: 'filter', dashboardId: FILTER_B })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'filter', dashboardId: FILTER_A })).toBe(false)
  })

  it('selects no Filter when filterId is empty and firstDashboardId is missing', () => {
    const selected = resolveTasksDrawerSelectedList({
      pathname: `/org/${ORG}/dashboard`,
      inboxTeamId: INBOX,
      firstDashboardId: null,
    })

    expect(selected).toBeNull()
  })
})

describe('resolveTasksDrawerSelectedList Review / Habits', () => {
  it('selects Review as drawer focus outside TaskListContext', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/review`))

    expect(selected).toEqual({ type: 'catchUp' })
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'catchUp' })).toBe(true)
  })

  it('selects Habits as drawer focus outside TaskListContext', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/habits`))

    expect(selected).toEqual({ type: 'habits' })
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'habits' })).toBe(true)
  })

  it('does not treat Review or Habits as TaskListContext variants', () => {
    const catchUp = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/review`))
    const habits = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/habits`))

    expect(catchUp?.type).toBe('catchUp')
    expect(habits?.type).toBe('habits')
    expect(catchUp).not.toHaveProperty('teamId')
    expect(habits).not.toHaveProperty('teamId')
  })
})

describe('at most one selected row', () => {
  it('selects only Habits on a habits path even with leftover list params', () => {
    const matches = matchingRows(`/org/${ORG}/habits`, { teamId: LIST_A })

    expect(map(matches, 'type')).toEqual(['planning'])
    expect(matches).toEqual([{ type: 'planning', id: 'habits' }])
  })

  it('selects only Review on a review path even with leftover filter params', () => {
    const matches = matchingRows(`/org/${ORG}/review`, { filterId: FILTER_A })

    expect(matches).toEqual([{ type: 'planning', id: 'catchUp' }])
  })

  it('selects only Inbox among drawer rows on the inbox team path', () => {
    expect(matchingRows(`/org/${ORG}/teams/${INBOX}/tasks`, { teamId: INBOX })).toEqual([
      { type: 'inbox', teamId: INBOX },
    ])
  })
})

describe('isTasksDrawerSelectedList planning and chrome rows', () => {
  it('matches Today', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/tasks/today`))
    expect(selected).toEqual({ type: 'today' })
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'today' })).toBe(true)
  })

  it('matches Shared Inbox', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/tasks/shared-inbox`))
    expect(selected).toEqual({ type: 'sharedInbox' })
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'sharedInbox' })).toBe(true)
  })

  it('matches Next 7 days', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/tasks/next-seven-days`))
    expect(selected).toEqual({ type: 'next7Days' })
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'next7Days' })).toBe(true)
  })

  it('matches Archive', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/tasks/archived`))
    expect(selected).toEqual({ type: 'archived' })
    expect(isTasksDrawerSelectedList(selected, { type: 'archive' })).toBe(true)
  })

  it('matches Completed', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/tasks/completed`))
    expect(selected).toEqual({ type: 'completed' })
    expect(isTasksDrawerSelectedList(selected, { type: 'completed' })).toBe(true)
  })

  it('matches a Tag without selecting another tag', () => {
    const selected = resolveTasksDrawerSelectedList(resolveArgs(`/org/${ORG}/tasks/tags/${TAG_A}`, { tagId: TAG_A }))
    expect(isTasksDrawerSelectedList(selected, { type: 'tag', tagId: TAG_A })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'tag', tagId: TAG_B })).toBe(false)
  })
})
