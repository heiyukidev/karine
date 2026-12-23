import { describe, expect, it } from 'vitest'
import { get } from 'lodash'
import {
  getReviewRoute,
  getHabitsRoute,
  getManageFiltersEditRoute,
  getManageFiltersNewRoute,
  getManageListsEditRoute,
  getManageListsNewRoute,
  getManageTagsEditRoute,
  getManageTagsNewRoute,
  getSettingsRoute,
  getTaskListRoute,
  getTaskEditRoute,
  isReviewPath,
  isHabitsPath,
  parseCurrentContext,
  type TaskListContext,
} from '../routes'

const ORG = 'org_1'
const TEAM = 'team_1'
const TAG = 'tag_1'
const FILTER = 'filter_1'

describe('getTaskListRoute', () => {
  const cases: { ctx: TaskListContext; path: string }[] = [
    { ctx: { type: 'today' }, path: '/org/[orgId]/tasks/today' },
    { ctx: { type: 'next7Days' }, path: '/org/[orgId]/tasks/next-seven-days' },
    { ctx: { type: 'archived' }, path: '/org/[orgId]/tasks/archived' },
    { ctx: { type: 'completed' }, path: '/org/[orgId]/tasks/completed' },
    { ctx: { type: 'sharedInbox' }, path: '/org/[orgId]/tasks/shared-inbox' },
    {
      ctx: { type: 'tag', tagId: TAG },
      path: '/org/[orgId]/tasks/tags/[tagId]',
    },
    {
      ctx: { type: 'team', teamId: TEAM },
      path: '/org/[orgId]/teams/[teamId]/tasks',
    },
    {
      ctx: { type: 'dashboard', filterId: FILTER },
      path: '/org/[orgId]/dashboard',
    },
  ]

  it.each(cases)('returns list route for $ctx.type', ({ ctx, path }) => {
    const route = getTaskListRoute(ORG, ctx)
    expect(route.pathname).toBe(path)
    expect(get(route.params, 'orgId')).toBe(ORG)
  })

  it('includes tagId for tag context', () => {
    const route = getTaskListRoute(ORG, { type: 'tag', tagId: TAG })
    expect(route.params).toEqual({ orgId: ORG, tagId: TAG })
  })

  it('includes teamId for team context', () => {
    const route = getTaskListRoute(ORG, { type: 'team', teamId: TEAM })
    expect(route.params).toEqual({ orgId: ORG, teamId: TEAM })
  })

  it('includes filterId for dashboard context', () => {
    const route = getTaskListRoute(ORG, {
      type: 'dashboard',
      filterId: FILTER,
    })
    expect(route.params).toEqual({ orgId: ORG, filterId: FILTER })
  })
})

describe('getManage catalog hrefs', () => {
  it('returns New List and Edit List routes', () => {
    expect(getManageListsNewRoute(ORG)).toEqual({
      pathname: '/org/[orgId]/manage/lists/new',
      params: { orgId: ORG },
    })
    expect(getManageListsEditRoute(ORG, TEAM)).toEqual({
      pathname: '/org/[orgId]/manage/lists/[listId]/edit',
      params: { orgId: ORG, listId: TEAM },
    })
  })

  it('returns New Tag and Edit Tag routes', () => {
    expect(getManageTagsNewRoute(ORG)).toEqual({
      pathname: '/org/[orgId]/manage/tags/new',
      params: { orgId: ORG },
    })
    expect(getManageTagsEditRoute(ORG, TAG)).toEqual({
      pathname: '/org/[orgId]/manage/tags/[tagId]/edit',
      params: { orgId: ORG, tagId: TAG },
    })
  })

  it('returns New Filter and Edit Filter routes', () => {
    expect(getManageFiltersNewRoute(ORG)).toEqual({
      pathname: '/org/[orgId]/manage/filters/new',
      params: { orgId: ORG },
    })
    expect(getManageFiltersEditRoute(ORG, FILTER)).toEqual({
      pathname: '/org/[orgId]/manage/filters/[filterId]/edit',
      params: { orgId: ORG, filterId: FILTER },
    })
  })
})

describe('getTaskEditRoute', () => {
  it('returns canonical task edit route', () => {
    expect(getTaskEditRoute(ORG, 'task_abc')).toEqual({
      pathname: '/org/[orgId]/task/[taskId]',
      params: { orgId: ORG, taskId: 'task_abc' },
    })
  })
})

describe('getHabitsRoute', () => {
  it('returns Habits as a route peer of Review', () => {
    expect(getHabitsRoute(ORG)).toEqual({
      pathname: '/org/[orgId]/habits',
      params: { orgId: ORG },
    })
    expect(getReviewRoute(ORG)).toEqual({
      pathname: '/org/[orgId]/review',
      params: { orgId: ORG },
    })
    expect(getReviewRoute(ORG, 'closeOut')).toEqual({
      pathname: '/org/[orgId]/review',
      params: { orgId: ORG, kind: 'closeOut' },
    })
  })
})

describe('isHabitsPath', () => {
  it('detects Habits overview and detail paths', () => {
    expect(isHabitsPath(`/org/${ORG}/habits`)).toBe(true)
    expect(isHabitsPath(`/org/${ORG}/habits/task_1`)).toBe(true)
  })

  it('does not treat Review or list paths as Habits', () => {
    expect(isHabitsPath(`/org/${ORG}/review`)).toBe(false)
    expect(isHabitsPath(`/org/${ORG}/tasks/today`)).toBe(false)
    expect(isReviewPath(`/org/${ORG}/habits`)).toBe(false)
    expect(isReviewPath(`/org/${ORG}/review`)).toBe(true)
  })
})

describe('getSettingsRoute', () => {
  it('returns canonical settings route', () => {
    expect(getSettingsRoute(ORG)).toEqual({
      pathname: '/org/[orgId]/settings',
      params: { orgId: ORG },
    })
  })
})

describe('parseCurrentContext', () => {
  it('parses today', () => {
    expect(parseCurrentContext(`/org/${ORG}/tasks/today`)).toEqual({
      type: 'today',
    })
  })

  it('parses today on task detail path (for replace behavior)', () => {
    expect(parseCurrentContext(`/org/${ORG}/tasks/today/task123`)).toEqual({ type: 'today' })
  })

  it('parses next-seven-days', () => {
    expect(parseCurrentContext(`/org/${ORG}/tasks/next-seven-days`)).toEqual({ type: 'next7Days' })
  })

  it('parses archived', () => {
    expect(parseCurrentContext(`/org/${ORG}/tasks/archived`)).toEqual({
      type: 'archived',
    })
  })

  it('parses completed', () => {
    expect(parseCurrentContext(`/org/${ORG}/tasks/completed`)).toEqual({
      type: 'completed',
    })
  })

  it('parses shared-inbox', () => {
    expect(parseCurrentContext(`/org/${ORG}/tasks/shared-inbox`)).toEqual({
      type: 'sharedInbox',
    })
  })

  it('parses tag from pathname segments', () => {
    expect(parseCurrentContext(`/org/${ORG}/tasks/tags/${TAG}`)).toEqual({ type: 'tag', tagId: TAG })
  })

  it('parses tag from params when pathname has tags prefix', () => {
    expect(
      parseCurrentContext(`/org/${ORG}/tasks/tags/${TAG}/extra`, {
        tagId: TAG,
      }),
    ).toEqual({ type: 'tag', tagId: TAG })
  })

  it('parses team from pathname', () => {
    expect(parseCurrentContext(`/org/${ORG}/teams/${TEAM}/tasks`)).toEqual({ type: 'team', teamId: TEAM })
  })

  it('parses team from params when pathname includes teams', () => {
    expect(
      parseCurrentContext(`/org/${ORG}/teams/${TEAM}/tasks`, {
        teamId: TEAM,
      }),
    ).toEqual({ type: 'team', teamId: TEAM })
  })

  it('parses dashboard with filterId from params', () => {
    expect(
      parseCurrentContext(`/org/${ORG}/dashboard`, {
        filterId: FILTER,
      }),
    ).toEqual({ type: 'dashboard', filterId: FILTER })
  })

  it('returns dashboard with empty filterId when param missing', () => {
    expect(parseCurrentContext(`/org/${ORG}/dashboard`)).toEqual({
      type: 'dashboard',
      filterId: '',
    })
  })

  it('returns null for unrelated paths', () => {
    expect(parseCurrentContext('/settings')).toBeNull()
    expect(parseCurrentContext('/')).toBeNull()
  })

  it('returns null for tag path without tagId', () => {
    expect(parseCurrentContext('/org/x/tasks/tags/')).toBeNull()
  })

  it('returns null for team path without teamId', () => {
    expect(parseCurrentContext('/org/x/teams/')).toBeNull()
  })
})

describe('parseCurrentContext round-trip with getTaskListRoute', () => {
  const contexts: TaskListContext[] = [
    { type: 'today' },
    { type: 'next7Days' },
    { type: 'archived' },
    { type: 'completed' },
    { type: 'sharedInbox' },
    { type: 'tag', tagId: TAG },
    { type: 'team', teamId: TEAM },
    { type: 'dashboard', filterId: FILTER },
  ]

  function resolvedListPath(orgId: string, ctx: TaskListContext): string {
    const r = getTaskListRoute(orgId, ctx)
    return r.pathname
      .replace('[orgId]', orgId)
      .replace('[tagId]', get(r.params, 'tagId') ?? '')
      .replace('[teamId]', get(r.params, 'teamId') ?? '')
  }

  it('round-trips each list context from getTaskListRoute', () => {
    for (const ctx of contexts) {
      const path = resolvedListPath(ORG, ctx)
      const extra =
        ctx.type === 'dashboard'
          ? { filterId: ctx.filterId }
          : ctx.type === 'team'
            ? { teamId: ctx.teamId }
            : ctx.type === 'tag'
              ? { tagId: ctx.tagId }
              : {}
      expect(parseCurrentContext(path, extra)).toEqual(ctx)
    }
  })
})
