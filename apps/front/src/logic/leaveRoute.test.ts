import { describe, expect, it } from 'vitest'
import { leaveRoute, type LeaveIntent, type LeaveLocation } from './leaveRoute'

const ORG = 'org_1'

const cases: Array<{ intent: LeaveIntent; location: LeaveLocation }> = [
  {
    intent: { kind: 'today', orgId: ORG },
    location: { name: 'org-tasks-today', params: { orgId: ORG } },
  },
  {
    intent: { kind: 'inbox', orgId: ORG, teamId: 'team_inbox' },
    location: { name: 'org-tasks-inbox', params: { orgId: ORG } },
  },
  {
    intent: { kind: 'list', orgId: ORG, teamId: 'team_house' },
    location: { name: 'tasks', params: { teamId: 'team_house' } },
  },
  {
    intent: { kind: 'tag', orgId: ORG, tagId: 'tag_leroy' },
    location: { name: 'org-tasks-tag', params: { orgId: ORG, tagId: 'tag_leroy' } },
  },
  {
    intent: { kind: 'filter', orgId: ORG, filterId: 'filter_today' },
    location: { name: 'dashboard', params: { orgId: ORG }, query: { filterId: 'filter_today' } },
  },
]

describe('leaveRoute', () => {
  it.each(cases)('pushes the location for a $intent.kind leave', ({ intent, location }) => {
    const pushed: LeaveLocation[] = []
    leaveRoute({ push: (next) => pushed.push(next) })(intent)
    expect(pushed).toEqual([location])
  })
})
