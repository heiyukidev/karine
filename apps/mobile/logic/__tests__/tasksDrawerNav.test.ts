import { describe, expect, it } from 'vitest'
import { find, map } from 'lodash'
import {
  TASKS_DRAWER_MENU_BUTTON_A11Y,
  buildTasksDrawerPlanningNavItems,
  planTasksDrawerPlanningNavigate,
  tasksDrawerNavButtonA11y,
} from '../tasksDrawerNav'

const ORG = 'org_abc'

describe('buildTasksDrawerPlanningNavItems', () => {
  it('includes Review with label and review route', () => {
    const items = buildTasksDrawerPlanningNavItems(ORG)
    const catchUp = find(items, (item) => item.id === 'catchUp')

    expect(catchUp).toEqual({
      id: 'catchUp',
      label: 'Review',
      route: {
        pathname: '/org/[orgId]/review',
        params: { orgId: ORG },
      },
    })
  })

  it('includes Habits with label and habits route', () => {
    const items = buildTasksDrawerPlanningNavItems(ORG)
    const habits = find(items, (item) => item.id === 'habits')

    expect(habits).toEqual({
      id: 'habits',
      label: 'Habits',
      route: {
        pathname: '/org/[orgId]/habits',
        params: { orgId: ORG },
      },
    })
  })

  it('places Review with other planning surfaces before Habits', () => {
    const items = buildTasksDrawerPlanningNavItems(ORG)

    expect(map(items, 'id')).toEqual(['sharedInbox', 'today', 'next7Days', 'catchUp', 'habits'])
  })
})

describe('planTasksDrawerPlanningNavigate', () => {
  const items = buildTasksDrawerPlanningNavItems(ORG)
  const item = (id: string) => find(items, (nav) => nav.id === id)!

  it('replaces Shared Inbox, Today, and Next 7 days onto their list routes', () => {
    expect(planTasksDrawerPlanningNavigate(item('sharedInbox'))).toEqual({
      method: 'replace',
      route: {
        pathname: '/org/[orgId]/tasks/shared-inbox',
        params: { orgId: ORG },
      },
    })
    expect(planTasksDrawerPlanningNavigate(item('today'))).toEqual({
      method: 'replace',
      route: {
        pathname: '/org/[orgId]/tasks/today',
        params: { orgId: ORG },
      },
    })
    expect(planTasksDrawerPlanningNavigate(item('next7Days'))).toEqual({
      method: 'replace',
      route: {
        pathname: '/org/[orgId]/tasks/next-seven-days',
        params: { orgId: ORG },
      },
    })
  })

  it('pushes Review and Habits onto their stack routes', () => {
    expect(planTasksDrawerPlanningNavigate(item('catchUp'))).toEqual({
      method: 'push',
      route: {
        pathname: '/org/[orgId]/review',
        params: { orgId: ORG },
      },
    })
    expect(planTasksDrawerPlanningNavigate(item('habits'))).toEqual({
      method: 'push',
      route: {
        pathname: '/org/[orgId]/habits',
        params: { orgId: ORG },
      },
    })
  })
})

describe('tasksDrawerNavButtonA11y', () => {
  it('marks drawer nav rows as buttons with their label', () => {
    expect(tasksDrawerNavButtonA11y('Inbox')).toEqual({
      accessibilityRole: 'button',
      accessibilityLabel: 'Inbox',
    })
  })

  it('marks the header menu as a button', () => {
    expect(TASKS_DRAWER_MENU_BUTTON_A11Y).toEqual({
      accessibilityRole: 'button',
      accessibilityLabel: 'Open menu',
    })
  })
})
