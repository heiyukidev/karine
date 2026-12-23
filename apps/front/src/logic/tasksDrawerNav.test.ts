import { describe, expect, it } from 'vitest'
import { find, map } from 'lodash'
import {
  TASKS_DRAWER_ARCHIVED_ROUTE,
  TASKS_DRAWER_COMPLETED_ROUTE,
  TASKS_DRAWER_INBOX_ROUTE,
  buildTasksDrawerPlanningNavItems,
  planTasksDrawerPlanningNavigate,
} from './tasksDrawerNav'

describe('buildTasksDrawerPlanningNavItems', () => {
  it('includes Shared Inbox, Today, and Next 7 days with Vue route names', () => {
    const items = buildTasksDrawerPlanningNavItems()

    expect(map(items, 'id')).toEqual(['sharedInbox', 'today', 'next7Days'])
    expect(find(items, (item) => item.id === 'sharedInbox')).toEqual({
      id: 'sharedInbox',
      label: 'Shared Inbox',
      routeName: 'org-tasks-shared-inbox',
    })
    expect(find(items, (item) => item.id === 'today')).toEqual({
      id: 'today',
      label: 'Today',
      routeName: 'org-tasks-today',
    })
    expect(find(items, (item) => item.id === 'next7Days')).toEqual({
      id: 'next7Days',
      label: 'Next 7 days',
      routeName: 'org-tasks-next-seven-days',
    })
  })
})

describe('planTasksDrawerPlanningNavigate', () => {
  const items = buildTasksDrawerPlanningNavItems()
  const item = (id: string) => find(items, (nav) => nav.id === id)!

  it('navigates Shared Inbox, Today, and Next 7 days onto their list routes', () => {
    expect(planTasksDrawerPlanningNavigate(item('sharedInbox'))).toEqual({
      name: 'org-tasks-shared-inbox',
    })
    expect(planTasksDrawerPlanningNavigate(item('today'))).toEqual({
      name: 'org-tasks-today',
    })
    expect(planTasksDrawerPlanningNavigate(item('next7Days'))).toEqual({
      name: 'org-tasks-next-seven-days',
    })
  })
})

describe('fixed tasks drawer routes', () => {
  it('exposes Inbox, Archive, and Completed route names', () => {
    expect(TASKS_DRAWER_INBOX_ROUTE).toBe('org-tasks-inbox')
    expect(TASKS_DRAWER_ARCHIVED_ROUTE).toBe('org-tasks-archived')
    expect(TASKS_DRAWER_COMPLETED_ROUTE).toBe('org-tasks-completed')
  })
})
