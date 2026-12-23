import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ORG_TASK_EDIT_ROUTE,
  DEFAULT_ORG_TASK_LIST_ROUTE,
  isOrgTaskListRoute,
  isOrgTaskRoute,
  oldBoardLinkLocation,
  resolveOrgId,
  resolveOrgTaskEditRouteName,
  resolveOrgTaskListRouteName,
} from './taskEditRoutes'

const TEAMS = [
  { _id: 'team-a', id: 'team-a', orgId: 'org-a' },
  { _id: 'team-b', id: 'team-b', orgId: 'org-b' },
]

describe('resolveOrgTaskEditRouteName', () => {
  it('maps list routes to matching edit routes', () => {
    expect(resolveOrgTaskEditRouteName('org-tasks-today')).toBe('org-tasks-today-edit-task')
    expect(resolveOrgTaskEditRouteName('org-tasks-tag')).toBe('org-tasks-tag-edit-task')
  })

  it('keeps edit routes unchanged', () => {
    expect(resolveOrgTaskEditRouteName('org-tasks-archived-edit-task')).toBe('org-tasks-archived-edit-task')
  })

  it('falls back to inbox edit route', () => {
    expect(resolveOrgTaskEditRouteName()).toBe(DEFAULT_ORG_TASK_EDIT_ROUTE)
    expect(resolveOrgTaskEditRouteName('unknown-route')).toBe(DEFAULT_ORG_TASK_EDIT_ROUTE)
  })
})

describe('resolveOrgTaskListRouteName', () => {
  it('maps edit routes back to list routes', () => {
    expect(resolveOrgTaskListRouteName('org-tasks-today-edit-task')).toBe('org-tasks-today')
  })

  it('keeps list routes unchanged', () => {
    expect(resolveOrgTaskListRouteName('org-tasks-completed')).toBe('org-tasks-completed')
  })

  it('falls back to inbox list route', () => {
    expect(resolveOrgTaskListRouteName()).toBe(DEFAULT_ORG_TASK_LIST_ROUTE)
    expect(resolveOrgTaskListRouteName('unknown-route')).toBe(DEFAULT_ORG_TASK_LIST_ROUTE)
  })
})

describe('isOrgTaskListRoute', () => {
  it('recognizes org task list routes', () => {
    expect(isOrgTaskListRoute('org-tasks-inbox')).toBe(true)
    expect(isOrgTaskListRoute('org-tasks-tag')).toBe(true)
  })

  it('rejects edit and team routes', () => {
    expect(isOrgTaskListRoute('org-tasks-inbox-edit-task')).toBe(false)
    expect(isOrgTaskListRoute('tasks')).toBe(false)
  })
})

describe('isOrgTaskRoute', () => {
  it('matches org task list and edit routes', () => {
    expect(isOrgTaskRoute('org-tasks-inbox')).toBe(true)
    expect(isOrgTaskRoute('org-tasks-inbox-edit-task')).toBe(true)
  })

  it('rejects non-org task routes', () => {
    expect(isOrgTaskRoute('tasks')).toBe(false)
    expect(isOrgTaskRoute('dashboard-edit-task')).toBe(false)
  })
})

describe('resolveOrgId', () => {
  it('prefers route org id', () => {
    expect(
      resolveOrgId({
        routeOrgId: 'org-from-route',
        routeTeamId: 'team-b',
        taskTeamId: 'team-a',
        teams: TEAMS,
      }),
    ).toBe('org-from-route')
  })

  it('falls back to route team org', () => {
    expect(
      resolveOrgId({
        routeTeamId: 'team-b',
        teams: TEAMS,
      }),
    ).toBe('org-b')
  })

  it('falls back to task team org when route team is missing', () => {
    expect(
      resolveOrgId({
        taskTeamId: 'team-a',
        teams: TEAMS,
      }),
    ).toBe('org-a')
  })

  it('does not guess org from unrelated teams', () => {
    expect(resolveOrgId({ teams: TEAMS })).toBeUndefined()
    expect(resolveOrgId({ routeTeamId: 'missing-team', teams: TEAMS })).toBeUndefined()
  })
})

describe('oldBoardLinkLocation', () => {
  it("opens the Task an old Board link named in '?task='", () => {
    expect(oldBoardLinkLocation('org-a', 'task-1')).toEqual({
      name: DEFAULT_ORG_TASK_EDIT_ROUTE,
      params: { orgId: 'org-a', taskId: 'task-1' },
    })
    expect(oldBoardLinkLocation('org-a', ['task-2', 'task-3'])).toEqual({
      name: DEFAULT_ORG_TASK_EDIT_ROUTE,
      params: { orgId: 'org-a', taskId: 'task-2' },
    })
  })

  it("lands on the Org's Home without a Task", () => {
    expect(oldBoardLinkLocation('org-a', undefined)).toEqual({ path: '/org/org-a/home' })
    expect(oldBoardLinkLocation('org-a', '')).toEqual({ path: '/org/org-a/home' })
    expect(oldBoardLinkLocation('org-a', null)).toEqual({ path: '/org/org-a/home' })
  })
})
