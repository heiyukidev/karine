import { describe, expect, it } from 'vitest'
import { every, filter, find, get, map } from 'lodash'
import { loadCatchUpBacklogForUser, loadReviewCardsForUser } from './catchUp'

type TableRow = Record<string, unknown> & { _id: string }

const VIEWER = 'user_viewer'
const OTHER = 'user_other'
const ORG = 'org_1'
const TEAM_INBOX = 'team_inbox'
const TEAM_WORK = 'team_work'
const TEAM_ORIGIN = 'team_origin'

const NOW_NOON = Date.UTC(2026, 0, 15, 12, 0, 0)
const OVERDUE_DUE = Date.UTC(2026, 0, 14, 8, 0, 0)
const DUE_TODAY = Date.UTC(2026, 0, 15, 8, 0, 0)

const createLoadCtx = (tables: {
  users?: TableRow[]
  teams?: TableRow[]
  teamMemberLinks?: TableRow[]
  tasks?: TableRow[]
  taskMemberships?: TableRow[]
  catchUpAttentionStates?: TableRow[]
  migrationFlags?: TableRow[]
}) => {
  const users = tables.users ?? []
  const teams = tables.teams ?? []
  const teamMemberLinks = tables.teamMemberLinks ?? []
  const tasks = tables.tasks ?? []
  const taskMemberships = tables.taskMemberships ?? []
  const catchUpAttentionStates = tables.catchUpAttentionStates ?? []
  const migrationFlags = tables.migrationFlags ?? []

  const tableRows = (table: string): TableRow[] => {
    if (table === 'users') return users
    if (table === 'teams') return teams
    if (table === 'teamMemberLinks') return teamMemberLinks
    if (table === 'tasks') return tasks
    if (table === 'taskMemberships') return taskMemberships
    if (table === 'catchUpAttentionStates') return catchUpAttentionStates
    if (table === 'migrationFlags') return migrationFlags
    return []
  }

  const matchIndex = (
    rows: TableRow[],
    indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown,
  ) => {
    const constraints: [string, unknown][] = []
    const q = {
      eq: (field: string, value: unknown) => {
        constraints.push([field, value])
        return q
      },
    }
    indexFn(q)
    return filter(rows, (row) => every(constraints, ([field, value]) => get(row, field) === value))
  }

  return {
    db: {
      normalizeId: (_table: string, id: string) => id,
      query: (table: string) => ({
        withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => ({
          collect: async () => matchIndex(tableRows(table), indexFn),
          unique: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
          first: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
        }),
        collect: async () => [...tableRows(table)],
      }),
      get: async (id: string) => {
        for (const table of ['tasks', 'users', 'teams', 'taskMemberships']) {
          const row = find(tableRows(table), (item) => item._id === id)
          if (row) return row
        }
        return null
      },
    },
  }
}

const membershipAndExcludedFixture = () => {
  const user = {
    _id: VIEWER,
    clerkId: 'clerk_viewer',
    catchUpExcludedTeamIds: [TEAM_WORK],
  }
  const ctx = createLoadCtx({
    users: [user],
    teams: [
      {
        _id: TEAM_INBOX,
        orgId: ORG,
        name: 'Inbox',
        memberIds: [VIEWER],
        ownerIds: [],
      },
      {
        _id: TEAM_WORK,
        orgId: ORG,
        name: 'Work',
        memberIds: [VIEWER],
        ownerIds: [],
      },
      {
        _id: TEAM_ORIGIN,
        orgId: ORG,
        name: 'Origin',
        memberIds: [OTHER],
        ownerIds: [],
      },
    ],
    tasks: [
      {
        _id: 'owned_overdue',
        title: 'owned_overdue',
        status: 'active',
        ownerId: VIEWER,
        teamId: TEAM_INBOX,
        dueTime: OVERDUE_DUE,
      },
      {
        _id: 'owned_today_excluded',
        title: 'owned_today_excluded',
        status: 'active',
        ownerId: VIEWER,
        teamId: TEAM_WORK,
        dueTime: DUE_TODAY,
      },
      {
        _id: 'placed_share',
        title: 'placed_share',
        status: 'active',
        ownerId: OTHER,
        teamId: TEAM_ORIGIN,
        dueTime: DUE_TODAY,
      },
      {
        _id: 'stranger_on_inbox',
        title: 'stranger_on_inbox',
        status: 'active',
        ownerId: OTHER,
        teamId: TEAM_INBOX,
        dueTime: OVERDUE_DUE,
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
  return { ctx, user }
}

const ids = (cards: Array<{ _id: string }>) => map(cards, '_id')

describe('loadCatchUpBacklogForUser', () => {
  it('unions placed membership tasks and drops excluded-team origin tasks', async () => {
    const { ctx, user } = membershipAndExcludedFixture()

    const backlog = await loadCatchUpBacklogForUser(ctx as never, {
      user: user as never,
      orgId: ORG,
      timezone: 'UTC',
      nowMs: NOW_NOON,
    })

    expect(ids(backlog.overdue)).toEqual(['owned_overdue'])
    expect(ids(backlog.dueToday)).toEqual(['placed_share'])
    expect(backlog.overdueCount).toBe(1)
    expect(backlog.dueTodayCount).toBe(1)
    expect(backlog.excludedTeamIds).toEqual([TEAM_WORK])
    expect(backlog.overdue[0]?.teamName).toBe('Inbox')
    expect(backlog.dueToday[0]?.teamName).toBe('Origin')
  })

  it('leaves out Tasks on a Collection, including one shared into a work List', async () => {
    const user = { _id: VIEWER, clerkId: 'clerk_viewer', catchUpExcludedTeamIds: [TEAM_WORK] }
    const ctx = createLoadCtx({
      users: [user],
      teams: [
        { _id: TEAM_INBOX, orgId: ORG, name: 'Inbox', memberIds: [VIEWER], ownerIds: [], isDeletable: false },
        { _id: TEAM_WORK, orgId: ORG, name: 'Work', memberIds: [VIEWER], ownerIds: [] },
        { _id: 'team_movies', orgId: ORG, name: 'Movies', memberIds: [VIEWER], ownerIds: [], kind: 'collection' },
        { _id: TEAM_ORIGIN, orgId: ORG, name: 'Books', memberIds: [OTHER], ownerIds: [], kind: 'collection' },
      ],
      tasks: [
        { _id: 'inbox_overdue', status: 'active', ownerId: VIEWER, teamId: TEAM_INBOX, dueTime: OVERDUE_DUE },
        { _id: 'movie_overdue', status: 'active', ownerId: VIEWER, teamId: 'team_movies', dueTime: OVERDUE_DUE },
        { _id: 'book_shared', status: 'active', ownerId: OTHER, teamId: TEAM_ORIGIN, dueTime: DUE_TODAY },
        { _id: 'work_today', status: 'active', ownerId: VIEWER, teamId: TEAM_WORK, dueTime: DUE_TODAY },
      ],
      taskMemberships: [{ _id: 'mem_book', taskId: 'book_shared', userId: VIEWER, teamId: TEAM_INBOX }],
    })

    const backlog = await loadCatchUpBacklogForUser(ctx as never, {
      user: user as never,
      orgId: ORG,
      timezone: 'UTC',
      nowMs: NOW_NOON,
    })

    expect(ids(backlog.overdue)).toEqual(['inbox_overdue'])
    expect(ids(backlog.dueToday)).toEqual([])
    expect(backlog.excludedTeamIds).toEqual([TEAM_WORK])
  })

  it('returns empty buckets with excludedTeamIds when every org team is excluded', async () => {
    const user = {
      _id: VIEWER,
      clerkId: 'clerk_viewer',
      catchUpExcludedTeamIds: [TEAM_INBOX, TEAM_WORK],
    }
    const ctx = createLoadCtx({
      users: [user],
      teams: [
        {
          _id: TEAM_INBOX,
          orgId: ORG,
          name: 'Inbox',
          memberIds: [VIEWER],
          ownerIds: [],
        },
        {
          _id: TEAM_WORK,
          orgId: ORG,
          name: 'Work',
          memberIds: [VIEWER],
          ownerIds: [],
        },
      ],
      tasks: [
        {
          _id: 'owned_overdue',
          title: 'owned_overdue',
          status: 'active',
          ownerId: VIEWER,
          teamId: TEAM_INBOX,
          dueTime: OVERDUE_DUE,
        },
      ],
    })

    const backlog = await loadCatchUpBacklogForUser(ctx as never, {
      user: user as never,
      orgId: ORG,
      timezone: 'UTC',
      nowMs: NOW_NOON,
    })

    expect(backlog).toEqual({
      overdue: [],
      dueToday: [],
      overdueCount: 0,
      dueTodayCount: 0,
      excludedTeamIds: [TEAM_INBOX, TEAM_WORK],
    })
  })
})

describe('loadReviewCardsForUser — Close out', () => {
  const TOMORROW_9 = Date.UTC(2026, 0, 16, 9, 0, 0)
  const TODAY_9 = Date.UTC(2026, 0, 15, 9, 0, 0)

  const attention = (targetId: string, reason: string, expiresAt: number, reviewKind?: string) => ({
    _id: `att_${targetId}`,
    userId: VIEWER,
    attentionTargetKind: 'task',
    attentionTargetId: targetId,
    reason,
    expiresAt,
    purgeAfter: expiresAt,
    ...(reviewKind ? { reviewKind } : {}),
  })

  const closeOutFixture = () => {
    const user = { _id: VIEWER, clerkId: 'clerk_viewer', catchUpExcludedTeamIds: [] }
    const task = (_id: string, dueTime?: number) => ({
      _id,
      title: _id,
      status: 'active',
      ownerId: VIEWER,
      teamId: TEAM_INBOX,
      ...(dueTime !== undefined ? { dueTime } : {}),
    })
    const ctx = createLoadCtx({
      users: [user],
      teams: [{ _id: TEAM_INBOX, orgId: ORG, name: 'Inbox', memberIds: [VIEWER], ownerIds: [] }],
      tasks: [
        task('late_undecided', OVERDUE_DUE),
        task('late_delayed_today', OVERDUE_DUE),
        task('late_decided_yesterday', OVERDUE_DUE),
        task('today_started_this_morning', DUE_TODAY),
        task('today_kept_in_close_out', DUE_TODAY),
        task('today_plain', DUE_TODAY),
        task('undated'),
      ],
      catchUpAttentionStates: [
        attention('late_delayed_today', 'delay', TOMORROW_9),
        attention('late_decided_yesterday', 'delay', TODAY_9),
        attention('today_started_this_morning', 'do', TOMORROW_9, 'startTheDay'),
        attention('today_kept_in_close_out', 'keep', TOMORROW_9, 'closeOut'),
      ],
    })
    return { ctx, user }
  }

  it('returns open Tasks starting today plus Late Tasks with no decision today', async () => {
    const { ctx, user } = closeOutFixture()

    const cards = await loadReviewCardsForUser(ctx as never, {
      user: user as never,
      orgId: ORG,
      timezone: 'UTC',
      nowMs: Date.UTC(2026, 0, 15, 17, 30, 0),
      kind: 'closeOut',
    })

    expect(ids(cards.overdue).sort()).toEqual(['late_decided_yesterday', 'late_undecided'])
    expect(ids(cards.dueToday).sort()).toEqual(['today_plain', 'today_started_this_morning'])
    expect(cards.overdueCount).toBe(2)
    expect(cards.dueTodayCount).toBe(2)
  })

  it('keeps Start the day hiding every active attention row', async () => {
    const { ctx, user } = closeOutFixture()

    const cards = await loadReviewCardsForUser(ctx as never, {
      user: user as never,
      orgId: ORG,
      timezone: 'UTC',
      nowMs: Date.UTC(2026, 0, 15, 9, 30, 0),
      kind: 'startTheDay',
    })

    expect(ids(cards.overdue).sort()).toEqual(['late_decided_yesterday', 'late_undecided'])
    expect(ids(cards.dueToday)).toEqual(['today_plain'])
  })

  it('refuses Weekly review, whose cards come by section from loadWeeklyReviewCardsForUser', async () => {
    const { ctx, user } = closeOutFixture()

    await expect(
      loadReviewCardsForUser(ctx as never, {
        user: user as never,
        orgId: ORG,
        timezone: 'UTC',
        nowMs: NOW_NOON,
        kind: 'weeklyReview',
      }),
    ).rejects.toThrow('Unsupported Review kind')
  })
})
