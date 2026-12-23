import { describe, expect, it } from 'vitest'

import { leaveRoute, type LeaveIntent, type LeaveRoute } from '../leaveRoute'

const ORG = 'org_1'

const cases: Array<{ intent: LeaveIntent; route: LeaveRoute }> = [
  {
    intent: { kind: 'today', orgId: ORG },
    route: { pathname: '/org/[orgId]/tasks/today', params: { orgId: ORG } },
  },
  {
    intent: { kind: 'inbox', orgId: ORG, teamId: 'team_inbox' },
    route: { pathname: '/org/[orgId]/teams/[teamId]/tasks', params: { orgId: ORG, teamId: 'team_inbox' } },
  },
  {
    intent: { kind: 'list', orgId: ORG, teamId: 'team_house' },
    route: { pathname: '/org/[orgId]/teams/[teamId]/tasks', params: { orgId: ORG, teamId: 'team_house' } },
  },
  {
    intent: { kind: 'tag', orgId: ORG, tagId: 'tag_leroy' },
    route: { pathname: '/org/[orgId]/tasks/tags/[tagId]', params: { orgId: ORG, tagId: 'tag_leroy' } },
  },
  {
    intent: { kind: 'filter', orgId: ORG, filterId: 'filter_today' },
    route: { pathname: '/org/[orgId]/dashboard', params: { orgId: ORG, filterId: 'filter_today' } },
  },
]

describe('leaveRoute', () => {
  it.each(cases)('replaces the route for a $intent.kind leave', ({ intent, route }) => {
    const replaced: LeaveRoute[] = []
    leaveRoute({ replace: (next) => replaced.push(next) })(intent)
    expect(replaced).toEqual([route])
  })
})
