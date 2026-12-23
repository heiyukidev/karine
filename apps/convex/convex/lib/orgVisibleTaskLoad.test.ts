import { describe, expect, it } from 'vitest'
import { map } from 'lodash'
import { createMultiTableMockCtx } from '../tasks.interactions.fixture.test'
import { loadOrgVisibleTasks } from './orgVisibleTaskLoad'
import { loadPlanningTasksForUser } from './planningList'

const VIEWER = 'user_viewer'
const OTHER = 'user_other'
const TEAM_INBOX = 'team_inbox'
const TEAM_ORIGIN = 'team_origin'

const visibleCtx = (tables: { tasks?: Record<string, unknown>[]; taskMemberships?: Record<string, unknown>[] }) =>
  createMultiTableMockCtx({
    users: [{ _id: VIEWER, clerkId: 'clerk_viewer' }],
    teams: [
      { _id: TEAM_INBOX, orgId: 'org_1', name: 'Inbox', memberIds: [VIEWER], ownerIds: [] },
      { _id: TEAM_ORIGIN, orgId: 'org_1', name: 'Origin', memberIds: [OTHER], ownerIds: [] },
    ],
    teamMemberLinks: [],
    tasks: tables.tasks ?? [],
    taskMemberships: tables.taskMemberships ?? [],
  }) as never

const ids = (tasks: Array<{ _id: string }>) => map(tasks, '_id')

describe('loadOrgVisibleTasks', () => {
  it('returns team Tasks union placed-membership Tasks for the viewer’s Lists, not owner-only', async () => {
    const ctx = visibleCtx({
      tasks: [
        {
          _id: 'owned_on_inbox',
          title: 'owned_on_inbox',
          status: 'active',
          ownerId: VIEWER,
          teamId: TEAM_INBOX,
        },
        {
          _id: 'other_member_on_inbox',
          title: 'other_member_on_inbox',
          status: 'active',
          ownerId: OTHER,
          teamId: TEAM_INBOX,
        },
        {
          _id: 'placed_share',
          title: 'placed_share',
          status: 'active',
          ownerId: OTHER,
          teamId: TEAM_ORIGIN,
        },
        {
          _id: 'other_list_only',
          title: 'other_list_only',
          status: 'active',
          ownerId: OTHER,
          teamId: TEAM_ORIGIN,
        },
      ],
      taskMemberships: [
        {
          _id: 'mem_placed',
          taskId: 'placed_share',
          userId: VIEWER,
          teamId: TEAM_INBOX,
        },
      ],
    })

    const { tasks, placedMembershipTaskIds } = await loadOrgVisibleTasks(ctx, {
      userId: VIEWER,
      teamIds: [TEAM_INBOX],
    })

    expect(ids(tasks).sort()).toEqual(['other_member_on_inbox', 'owned_on_inbox', 'placed_share'])
    expect([...placedMembershipTaskIds]).toEqual(['placed_share'])
  })

  it('returns an empty load when the viewer has no Lists', async () => {
    const ctx = visibleCtx({
      tasks: [
        {
          _id: 'owned_on_inbox',
          title: 'owned_on_inbox',
          status: 'active',
          ownerId: VIEWER,
          teamId: TEAM_INBOX,
        },
      ],
    })

    expect(await loadOrgVisibleTasks(ctx, { userId: VIEWER, teamIds: [] })).toEqual({
      tasks: [],
      placedMembershipTaskIds: new Set(),
    })
  })

  it('fetches team Tasks by status when status is set, without dropping placed membership of other statuses', async () => {
    const ctx = visibleCtx({
      tasks: [
        {
          _id: 'active_on_inbox',
          title: 'active_on_inbox',
          status: 'active',
          ownerId: VIEWER,
          teamId: TEAM_INBOX,
        },
        {
          _id: 'completed_on_inbox',
          title: 'completed_on_inbox',
          status: 'completed',
          ownerId: VIEWER,
          teamId: TEAM_INBOX,
        },
        {
          _id: 'placed_completed',
          title: 'placed_completed',
          status: 'completed',
          ownerId: OTHER,
          teamId: TEAM_ORIGIN,
        },
      ],
      taskMemberships: [
        {
          _id: 'mem_placed',
          taskId: 'placed_completed',
          userId: VIEWER,
          teamId: TEAM_INBOX,
        },
      ],
    })

    const { tasks, placedMembershipTaskIds } = await loadOrgVisibleTasks(ctx, {
      userId: VIEWER,
      teamIds: [TEAM_INBOX],
      status: 'active',
    })

    expect(ids(tasks).sort()).toEqual(['active_on_inbox', 'placed_completed'])
    expect([...placedMembershipTaskIds]).toEqual(['placed_completed'])
  })
})

describe('loadPlanningTasksForUser', () => {
  it('adapts org-visible Task load for the given Lists', async () => {
    const ctx = visibleCtx({
      tasks: [
        {
          _id: 'owned_on_inbox',
          title: 'owned_on_inbox',
          status: 'active',
          ownerId: VIEWER,
          teamId: TEAM_INBOX,
        },
        {
          _id: 'placed_share',
          title: 'placed_share',
          status: 'active',
          ownerId: OTHER,
          teamId: TEAM_ORIGIN,
        },
      ],
      taskMemberships: [
        {
          _id: 'mem_placed',
          taskId: 'placed_share',
          userId: VIEWER,
          teamId: TEAM_INBOX,
        },
      ],
    })

    const planningTasks = await loadPlanningTasksForUser(ctx, { userId: VIEWER, teamIds: [TEAM_INBOX] })
    const { tasks } = await loadOrgVisibleTasks(ctx, { userId: VIEWER, teamIds: [TEAM_INBOX] })

    expect(ids(planningTasks).sort()).toEqual(ids(tasks).sort())
    expect(ids(planningTasks).sort()).toEqual(['owned_on_inbox', 'placed_share'])
  })
})
