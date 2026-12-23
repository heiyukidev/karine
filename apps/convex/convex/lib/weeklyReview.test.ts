import { describe, expect, it } from 'vitest'
import { every, filter, find, get, map, range } from 'lodash'
import { summarizeWeeklyReviewCards } from './reviewCardSummary'
import { loadWeeklyReviewCardsForUser } from './weeklyReview'

type TableRow = Record<string, unknown> & { _id: string }

const VIEWER = 'user_viewer'
const OTHER = 'user_other'
const ORG = 'org_1'
const INBOX = 'team_inbox'
const WORK = 'team_work'
const SHARED = 'team_shared'
const MOVIES = 'team_movies'
const EXCLUDED = 'team_excluded'

const NOW = Date.UTC(2026, 0, 16, 17, 30, 0)
const TOMORROW_9 = Date.UTC(2026, 0, 17, 9, 0, 0)

const createLoadCtx = (tables: {
  teams: TableRow[]
  tasks: TableRow[]
  taskMemberships?: TableRow[]
  catchUpAttentionStates?: TableRow[]
}) => {
  const tableRows = (table: string): TableRow[] => {
    if (table === 'teams') return tables.teams
    if (table === 'tasks') return tables.tasks
    if (table === 'taskMemberships') return tables.taskMemberships ?? []
    if (table === 'catchUpAttentionStates') return tables.catchUpAttentionStates ?? []
    return []
  }
  type RangeOp = 'eq' | 'gt' | 'gte' | 'lt' | 'lte'
  type IndexQ = Record<RangeOp, (field: string, value: unknown) => IndexQ>
  const inRange = (op: RangeOp, actual: unknown, bound: unknown): boolean => {
    if (op === 'eq') return actual === bound
    // Like Convex, a missing field sorts below every number.
    if (typeof actual !== 'number' || typeof bound !== 'number') return op === 'lt' || op === 'lte'
    if (op === 'gt') return actual > bound
    if (op === 'gte') return actual >= bound
    if (op === 'lt') return actual < bound
    return actual <= bound
  }
  const matchIndex = (rows: TableRow[], indexFn: (q: IndexQ) => unknown) => {
    const constraints: [RangeOp, string, unknown][] = []
    const q = {} as IndexQ
    for (const op of ['eq', 'gt', 'gte', 'lt', 'lte'] as const) {
      q[op] = (field, value) => {
        constraints.push([op, field, value])
        return q
      }
    }
    indexFn(q)
    return filter(rows, (row) => every(constraints, ([op, field, value]) => inRange(op, get(row, field), value)))
  }
  const indexReads: string[] = []
  return {
    indexReads,
    db: {
      normalizeId: (_table: string, id: string) => id,
      query: (table: string) => ({
        withIndex: (name: string, indexFn: (q: IndexQ) => unknown) => ({
          collect: async () => {
            indexReads.push(`${table}.${name}`)
            return matchIndex(tableRows(table), indexFn)
          },
          take: async (n: number) => {
            indexReads.push(`${table}.${name}`)
            return matchIndex(tableRows(table), indexFn).slice(0, n)
          },
          unique: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
          first: async () => matchIndex(tableRows(table), indexFn)[0] ?? null,
        }),
        collect: async () => [...tableRows(table)],
      }),
      get: async (id: string) => {
        for (const table of ['tasks', 'teams', 'taskMemberships']) {
          const row = find(tableRows(table), (item) => item._id === id)
          if (row) return row
        }
        return null
      },
    },
  }
}

const viewer = { _id: VIEWER, clerkId: 'clerk_viewer', catchUpExcludedTeamIds: [EXCLUDED] }

const teams: TableRow[] = [
  { _id: INBOX, orgId: ORG, name: 'Inbox', memberIds: [VIEWER], ownerIds: [], isDeletable: false },
  { _id: WORK, orgId: ORG, name: 'Work', memberIds: [VIEWER, OTHER], ownerIds: [] },
  { _id: SHARED, orgId: ORG, name: 'Origin', memberIds: [OTHER], ownerIds: [] },
  { _id: MOVIES, orgId: ORG, name: 'Movies', memberIds: [VIEWER], ownerIds: [], kind: 'collection' },
  { _id: EXCLUDED, orgId: ORG, name: 'Excluded', memberIds: [VIEWER], ownerIds: [] },
]

const task = (_id: string, createdAt: number, overrides: Record<string, unknown> = {}): TableRow => ({
  _id,
  _creationTime: createdAt,
  title: _id,
  status: 'active',
  priority: 'none',
  ownerId: VIEWER,
  teamId: INBOX,
  ...overrides,
})

const paused = (rootId: string) => ({ rrule: 'FREQ=WEEKLY', timezone: 'UTC', isActive: false, rootTaskId: rootId })

const load = (ctx: ReturnType<typeof createLoadCtx>) =>
  loadWeeklyReviewCardsForUser(ctx as never, { user: viewer as never, orgId: ORG, nowMs: NOW })

const ids = (cards: Array<{ _id: string }>) => map(cards, '_id')

describe('Weekly review No date', () => {
  it('takes the oldest 15 open Tasks with no start and reports the full count', async () => {
    const tasks = map(range(20), (n) => task(`nodate_${String(n).padStart(2, '0')}`, 1_000 + (19 - n)))
    const ctx = createLoadCtx({ teams, tasks })

    const { sections } = await load(ctx)

    expect(sections.noDate.total).toBe(20)
    expect(sections.noDate.cards).toHaveLength(15)
    expect(ids(sections.noDate.cards)[0]).toBe('nodate_19')
    expect(ids(sections.noDate.cards)[14]).toBe('nodate_05')
  })

  it('leaves out started, closed, Series and kept Tasks', async () => {
    const ctx = createLoadCtx({
      teams,
      tasks: [
        task('no_start', 3),
        task('started', 1, { dueTime: Date.UTC(2026, 0, 20) }),
        task('completed', 2, { status: 'completed' }),
        task('archived', 4, { status: 'archived' }),
        task('series_no_start', 5, { recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true } }),
        task('kept_this_week', 6),
        task('kept_in_close_out', 7),
      ],
      catchUpAttentionStates: [
        {
          _id: 'att_1',
          userId: VIEWER,
          attentionTargetKind: 'task',
          attentionTargetId: 'kept_this_week',
          reason: 'keep',
          reviewKind: 'weeklyReview',
          expiresAt: TOMORROW_9,
        },
        {
          _id: 'att_2',
          userId: VIEWER,
          attentionTargetKind: 'task',
          attentionTargetId: 'kept_in_close_out',
          reason: 'keep',
          reviewKind: 'closeOut',
          expiresAt: TOMORROW_9,
        },
      ],
    })

    const { sections } = await load(ctx)

    expect(ids(sections.noDate.cards)).toEqual(['no_start', 'kept_in_close_out'])
  })

  it('leaves out Tasks on a Collection, including one shared into a work List, and on excluded Lists', async () => {
    const withBooks = createLoadCtx({
      teams: [
        ...teams,
        { _id: 'team_books', orgId: ORG, name: 'Books', memberIds: [OTHER], ownerIds: [], kind: 'collection' },
      ],
      tasks: [
        task('inbox', 1),
        task('movie', 2, { teamId: MOVIES }),
        task('book_shared', 3, { ownerId: OTHER, teamId: 'team_books' }),
        task('excluded', 4, { teamId: EXCLUDED }),
      ],
      taskMemberships: [{ _id: 'mem_book', taskId: 'book_shared', userId: VIEWER, teamId: INBOX }],
    })

    const { sections, excludedTeamIds } = await load(withBooks)

    expect(ids(sections.noDate.cards)).toEqual(['inbox'])
    expect(excludedTeamIds).toEqual([EXCLUDED])
  })

  it("shows a teammate's Task only when it is assigned to the viewer, and then only keep and done", async () => {
    const ctx = createLoadCtx({
      teams,
      tasks: [
        task('mine', 1),
        task('teammate_on_shared_list', 2, { ownerId: OTHER, teamId: WORK }),
        task('assigned_to_me', 3, { ownerId: OTHER, teamId: SHARED }),
      ],
      taskMemberships: [{ _id: 'mem_1', taskId: 'assigned_to_me', userId: VIEWER, teamId: INBOX }],
    })

    const cards = await load(ctx)
    const summary = summarizeWeeklyReviewCards(cards, { viewerUserId: VIEWER })

    expect(ids(cards.sections.noDate.cards)).toEqual(['mine', 'assigned_to_me'])
    expect(map(summary.sections[0]?.cards, (card) => ['taskId' in card ? card.taskId : null, card.decisions])).toEqual([
      ['mine', ['pickDate', 'keep', 'done', 'archive']],
      ['assigned_to_me', ['keep', 'done']],
    ])
  })
})

describe('Weekly review Paused Series', () => {
  it('shows one card per Paused Series the viewer owns, oldest first', async () => {
    const ctx = createLoadCtx({
      teams,
      tasks: [
        task('gym', 5, { dueTime: Date.UTC(2026, 0, 2), recurrence: paused('gym') }),
        task('gym_next', 6, { dueTime: Date.UTC(2026, 0, 9), recurrence: paused('gym') }),
        task('piano', 2, { dueTime: Date.UTC(2026, 0, 3), recurrence: paused('piano') }),
        task('active_series', 1, {
          dueTime: Date.UTC(2026, 0, 3),
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, rootTaskId: 'active_series' },
        }),
        task('archived_series', 3, { status: 'archived', dueTime: Date.UTC(2026, 0, 3), recurrence: paused('x') }),
        task('google_off', 4, {
          dueTime: Date.UTC(2026, 0, 3),
          recurrence: paused('google_off'),
          externalSource: { kind: 'google-event' },
        }),
      ],
    })

    const { sections } = await load(ctx)

    expect(sections.pausedSeries.total).toBe(2)
    expect(map(sections.pausedSeries.cards, 'title')).toEqual(['piano', 'gym'])
    expect(sections.pausedSeries.cards[0]?.teamName).toBe('Inbox')
  })

  it("leaves out a teammate's Paused Series, even one shared to the viewer, and Collections", async () => {
    const ctx = createLoadCtx({
      teams,
      tasks: [
        task('mine', 1, { dueTime: Date.UTC(2026, 0, 2), recurrence: paused('mine') }),
        task('theirs_on_work', 2, { ownerId: OTHER, teamId: WORK, dueTime: 1, recurrence: paused('theirs_on_work') }),
        task('theirs_shared', 3, { ownerId: OTHER, teamId: SHARED, dueTime: 1, recurrence: paused('theirs_shared') }),
        task('movie_night', 4, { teamId: MOVIES, dueTime: 1, recurrence: paused('movie_night') }),
      ],
      taskMemberships: [{ _id: 'mem_1', taskId: 'theirs_shared', userId: VIEWER, teamId: INBOX }],
    })

    const cards = await load(ctx)
    const summary = summarizeWeeklyReviewCards(cards, { viewerUserId: VIEWER })

    expect(ids(cards.sections.pausedSeries.cards)).toEqual(['mine'])
    expect(ids(cards.sections.noDate.cards)).toEqual([])
    expect(find(summary.sections, { section: 'pausedSeries' })).toMatchObject({
      section: 'pausedSeries',
      label: 'Paused Series',
      total: 1,
      cards: [{ taskId: 'mine', decisions: ['resume', 'archive', 'keep'] }],
    })
  })
})

const DAY = 24 * 60 * 60 * 1000

describe('Weekly review Stale Lists', () => {
  const list = (_id: string, daysQuiet: number | undefined, overrides: Record<string, unknown> = {}): TableRow => ({
    _id,
    orgId: ORG,
    name: _id,
    memberIds: [VIEWER],
    ownerIds: [VIEWER],
    isActive: true,
    isDeletable: true,
    ...(daysQuiet === undefined ? {} : { lastActivityAt: NOW - daysQuiet * DAY }),
    ...overrides,
  })

  it('shows a tasks List quiet for 15 days and not one quiet for 13, through the List last activity index', async () => {
    const ctx = createLoadCtx({ teams: [list('quiet_15', 15), list('quiet_13', 13)], tasks: [] })

    const { sections } = await load(ctx)

    expect(ids(sections.staleLists.cards)).toEqual(['quiet_15'])
    expect(sections.staleLists.total).toBe(1)
    expect(sections.staleLists.cards[0]).toEqual({
      _id: 'quiet_15',
      name: 'quiet_15',
      lastActivityAt: NOW - 15 * DAY,
      ownerIds: [VIEWER],
    })
    expect(ctx.indexReads).toContain('teams.by_orgId_and_lastActivityAt')
  })

  it('never shows the Inbox or a Collection, however quiet', async () => {
    const ctx = createLoadCtx({
      teams: [
        list('inbox', 40, { name: 'Inbox', isDeletable: false }),
        list('movies', 40, { kind: 'collection' }),
        list('work', 40),
      ],
      tasks: [],
    })

    const { sections } = await load(ctx)

    expect(ids(sections.staleLists.cards)).toEqual(['work'])
  })

  it("leaves out archived, excluded, unstamped and other members' Lists, quietest first", async () => {
    const ctx = createLoadCtx({
      teams: [
        list('quiet_20', 20),
        list('quiet_60', 60),
        list('archived', 30, { isActive: false }),
        list(EXCLUDED, 30),
        list('never_stamped', undefined),
        list('not_mine', 30, { memberIds: [OTHER], ownerIds: [OTHER] }),
        list('other_org', 30, { orgId: 'org_2' }),
      ],
      tasks: [],
    })

    const { sections } = await load(ctx)

    expect(ids(sections.staleLists.cards)).toEqual(['quiet_60', 'quiet_20'])
  })

  it('offers archive and mark as Collection to the List owner only', async () => {
    const ctx = createLoadCtx({
      teams: [list('mine', 20), list('shared_with_me', 30, { memberIds: [VIEWER, OTHER], ownerIds: [OTHER] })],
      tasks: [],
    })

    const summary = summarizeWeeklyReviewCards(await load(ctx), { viewerUserId: VIEWER, nowMs: NOW })

    expect(map(summary.sections, 'section')).toEqual(['noDate', 'staleLists', 'missedHabitTargets', 'pausedSeries'])
    expect(summary.sections[1]).toMatchObject({
      section: 'staleLists',
      label: 'Stale Lists',
      total: 2,
      cards: [
        { listId: 'shared_with_me', isOwner: false, daysSinceActivity: 30, decisions: ['open', 'keep'] },
        {
          listId: 'mine',
          isOwner: true,
          daysSinceActivity: 20,
          decisions: ['open', 'archive', 'markCollection', 'keep'],
        },
      ],
    })
  })
})
