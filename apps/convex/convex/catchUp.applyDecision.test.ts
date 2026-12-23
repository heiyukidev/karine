import { afterEach, describe, expect, it, vi } from 'vitest'
import { every, filter, find, get, map } from 'lodash'
import { DateTime } from 'luxon'
import * as productAnalytics from './lib/productAnalytics'
import * as taskShare from './lib/taskShare'
import * as taskWrite from './lib/taskWrite'
import { CATCH_UP_ATTENTION_REASON } from '@karine/types/catch-up'
import { applyCatchUpDecision, applyCatchUpDecisionForUser } from './lib/catchUp'

const userId = 'user_1'
const delegateId = 'delegate_1'
const ownerId = 'owner_1'
const teamId = 'team_a'
const originTeamId = 'team_origin'
const orgId = 'org_1'

const karineRecurringTask = {
  _id: 'habit_root',
  ownerId: userId,
  teamId,
  status: 'active',
  title: 'Daily habit',
  dueTime: Date.UTC(2026, 0, 1, 8, 0, 0),
  recurrence: {
    rrule: 'FREQ=DAILY',
    timezone: 'UTC',
    isActive: true,
    rootTaskId: 'habit_root',
  },
  tracking: {
    trackingIntervals: [{ startAt: Date.UTC(2026, 0, 1, 0, 0, 0) }],
  },
}

const plainOverdueTask = {
  _id: 'plain_task',
  ownerId: userId,
  teamId,
  status: 'active',
  title: 'Plain overdue',
  dueTime: Date.UTC(2026, 0, 1, 8, 0, 0),
}

const placedDelegateTask = {
  _id: 'shared_task',
  ownerId,
  teamId: originTeamId,
  status: 'active',
  title: 'Shared overdue',
  dueTime: Date.UTC(2026, 0, 1, 8, 0, 0),
}

const delegateUser = {
  _id: delegateId,
  catchUpExcludedTeamIds: [],
} as never

const makeCatchUpCtx = (task: Record<string, unknown>) => {
  const attentionRows: Array<Record<string, unknown>> = []
  const taskList = [task]
  return {
    attentionRows,
    ctx: {
      db: {
        normalizeId: (_table: string, id: string) => id,
        get: async (id: string) => taskList.find((row) => row._id === id) ?? null,
        query: (table: string) => ({
          withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
            const constraints: Array<[string, unknown]> = []
            const q = {
              eq: (field: string, value: unknown) => {
                constraints.push([field, value])
                return q
              },
            }
            indexFn(q)
            return {
              collect: async () => {
                if (table === 'tasks') {
                  return taskList.filter((row) =>
                    constraints.every(([field, value]) => {
                      if (field === 'recurrence.rootTaskId') {
                        return (row.recurrence as { rootTaskId?: string } | undefined)?.rootTaskId === value
                      }
                      return row[field] === value
                    }),
                  )
                }
                return []
              },
              unique: async () => {
                if (table !== 'catchUpAttentionStates') return null
                return attentionRows.find((row) => constraints.every(([field, value]) => row[field] === value)) ?? null
              },
            }
          },
        }),
        insert: async (_table: string, doc: Record<string, unknown>) => {
          const id = `att_${attentionRows.length}`
          attentionRows.push({ ...doc, _id: id })
          return id
        },
        patch: async (id: string, patch: Record<string, unknown>) => {
          const row = attentionRows.find((entry) => entry._id === id)
          if (row) Object.assign(row, patch)
        },
      },
    },
  }
}

const makeSeriesCatchUpCtx = (tasks: Array<Record<string, unknown>>) => {
  const attentionRows: Array<Record<string, unknown>> = []
  const taskList = map(tasks, (task) => ({ ...task }))
  return {
    attentionRows,
    ctx: {
      db: {
        normalizeId: (_table: string, id: string) => id,
        get: async (id: string) => taskList.find((task) => task._id === id) ?? null,
        query: (table: string) => ({
          withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
            const constraints: Array<[string, unknown]> = []
            const q = {
              eq: (field: string, value: unknown) => {
                constraints.push([field, value])
                return q
              },
            }
            indexFn(q)
            return {
              collect: async () => {
                if (table === 'tasks') {
                  return taskList.filter((task) =>
                    constraints.every(([field, value]) => {
                      if (field === 'recurrence.rootTaskId') {
                        return (task.recurrence as { rootTaskId?: string } | undefined)?.rootTaskId === value
                      }
                      return task[field] === value
                    }),
                  )
                }
                return []
              },
              unique: async () => {
                if (table !== 'catchUpAttentionStates') return null
                return attentionRows.find((row) => constraints.every(([field, value]) => row[field] === value)) ?? null
              },
            }
          },
        }),
        insert: async (_table: string, doc: Record<string, unknown>) => {
          const id = `att_${attentionRows.length}`
          attentionRows.push({ ...doc, _id: id })
          return id
        },
        patch: async (id: string, patch: Record<string, unknown>) => {
          const row = attentionRows.find((entry) => entry._id === id)
          if (row) Object.assign(row, patch)
        },
      },
    },
  }
}

describe('applyCatchUpDecision', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const ownerUser = { _id: userId, catchUpExcludedTeamIds: [] } as never

  it('writes Catch Up attention for overdue Karine virtual do without mutating dueTime', async () => {
    const overdueOccurrence = Date.UTC(2026, 0, 10, 8, 0, 0)
    const fixedNow = Date.UTC(2026, 0, 15, 12, 0, 0)
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(fixedNow)

    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
    const updateTask = vi.spyOn(taskWrite, 'updateForUserInner').mockResolvedValue(karineRecurringTask as never)

    const { ctx, attentionRows } = makeCatchUpCtx(karineRecurringTask)

    const result = await applyCatchUpDecision(ctx as never, ownerUser, {
      decision: 'do',
      taskId: `habit_root::${overdueOccurrence}`,
      timezone: 'UTC',
      membershipTaskIds: new Set(),
      nowMs: fixedNow,
    })

    expect(result.ok).toBe(true)
    expect(updateTask).not.toHaveBeenCalled()
    expect(attentionRows).toHaveLength(1)
    expect(attentionRows[0]).toMatchObject({
      userId,
      attentionTargetKind: 'series',
      attentionTargetId: 'habit_root',
      reason: CATCH_UP_ATTENTION_REASON.do,
    })
    expect(attentionRows[0].expiresAt).toBe(Date.UTC(2026, 0, 16, 9, 0, 0))

    nowSpy.mockRestore()
  })

  it('expires Catch Up attention at 09:00 tomorrow in America/New_York', async () => {
    const overdueOccurrence = Date.UTC(2026, 0, 10, 8, 0, 0)
    const fixedNow = Date.UTC(2026, 0, 15, 12, 0, 0)
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(fixedNow)

    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
    vi.spyOn(taskWrite, 'updateForUserInner').mockResolvedValue(karineRecurringTask as never)

    const { ctx, attentionRows } = makeCatchUpCtx(karineRecurringTask)

    await applyCatchUpDecision(ctx as never, ownerUser, {
      decision: 'do',
      taskId: `habit_root::${overdueOccurrence}`,
      timezone: 'America/New_York',
      membershipTaskIds: new Set(),
      nowMs: fixedNow,
    })

    expect(attentionRows[0].expiresAt).toBe(Date.UTC(2026, 0, 16, 14, 0, 0))

    nowSpy.mockRestore()
  })

  it("expires Catch Up attention at tomorrow's Start the day time when the user set one", async () => {
    const overdueOccurrence = Date.UTC(2026, 0, 10, 8, 0, 0)
    const fixedNow = Date.UTC(2026, 0, 15, 12, 0, 0)
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(fixedNow)

    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
    vi.spyOn(taskWrite, 'updateForUserInner').mockResolvedValue(karineRecurringTask as never)

    const { ctx, attentionRows } = makeCatchUpCtx(karineRecurringTask)
    const earlyRiser = {
      _id: userId,
      catchUpExcludedTeamIds: [],
      reviewTimes: { startTheDay: { hour: 6, minute: 30 } },
    }

    await applyCatchUpDecision(ctx as never, earlyRiser as never, {
      decision: 'do',
      taskId: `habit_root::${overdueOccurrence}`,
      timezone: 'America/New_York',
      membershipTaskIds: new Set(),
      nowMs: fixedNow,
    })

    expect(attentionRows[0].expiresAt).toBe(Date.UTC(2026, 0, 16, 11, 30, 0))

    nowSpy.mockRestore()
  })

  it('moves overdue non-recurring do to today via Task write update and writes attention', async () => {
    const fixedNow = Date.UTC(2026, 0, 15, 12, 0, 0)
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(fixedNow)
    const startOfToday = DateTime.fromMillis(fixedNow, { zone: 'UTC' }).startOf('day').toMillis()

    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
    const updateTask = vi.spyOn(taskWrite, 'updateForUserInner').mockResolvedValue(plainOverdueTask as never)

    const { ctx, attentionRows } = makeCatchUpCtx(plainOverdueTask)

    await applyCatchUpDecision(ctx as never, ownerUser, {
      decision: 'do',
      taskId: 'plain_task',
      timezone: 'UTC',
      membershipTaskIds: new Set(),
      nowMs: fixedNow,
    })

    expect(updateTask).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ _id: userId }),
      expect.objectContaining({
        taskId: 'plain_task',
        dueTime: startOfToday,
      }),
    )
    expect(attentionRows).toHaveLength(1)
    expect(attentionRows[0]).toMatchObject({
      userId,
      attentionTargetKind: 'task',
      attentionTargetId: 'plain_task',
      reason: CATCH_UP_ATTENTION_REASON.do,
    })

    nowSpy.mockRestore()
  })

  it('moves overdue Google-synced recurrence do to today via Task write update', async () => {
    const googleOverdueTask = {
      _id: 'google_series',
      ownerId: userId,
      teamId,
      status: 'active',
      title: 'Google series',
      dueTime: Date.UTC(2026, 0, 1, 8, 0, 0),
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1' },
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        rootTaskId: 'google_series',
      },
    }
    const fixedNow = Date.UTC(2026, 0, 15, 12, 0, 0)
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(fixedNow)
    const startOfToday = DateTime.fromMillis(fixedNow, { zone: 'UTC' }).startOf('day').toMillis()

    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
    const updateTask = vi.spyOn(taskWrite, 'updateForUserInner').mockResolvedValue(googleOverdueTask as never)

    const { ctx } = makeCatchUpCtx(googleOverdueTask)

    await applyCatchUpDecision(ctx as never, ownerUser, {
      decision: 'do',
      taskId: 'google_series',
      timezone: 'UTC',
      membershipTaskIds: new Set(),
      nowMs: fixedNow,
    })

    expect(updateTask).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ _id: userId }),
      expect.objectContaining({
        taskId: 'google_series',
        dueTime: startOfToday,
      }),
    )

    nowSpy.mockRestore()
  })

  it('does not move overdue Karine do to today when loaded row is completed inactive root with active head', async () => {
    const overdueOccurrence = Date.UTC(2026, 0, 10, 8, 0, 0)
    const headDue = Date.UTC(2026, 0, 15, 8, 0, 0)
    const fixedNow = Date.UTC(2026, 0, 15, 12, 0, 0)
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(fixedNow)

    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
    const updateTask = vi.spyOn(taskWrite, 'updateForUserInner')

    const completedRoot = {
      _id: 'habit_root',
      ownerId: userId,
      teamId,
      status: 'completed',
      title: 'Daily habit',
      dueTime: Date.UTC(2026, 0, 1, 8, 0, 0),
      completedAt: Date.UTC(2026, 0, 1, 9, 0, 0),
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: false,
        rootTaskId: 'habit_root',
        endAt: Date.UTC(2026, 0, 1, 9, 0, 0),
      },
      tracking: {
        trackingIntervals: [{ startAt: Date.UTC(2026, 0, 1, 0, 0, 0) }],
      },
    }
    const activeHead = {
      _id: 'habit_head',
      ownerId: userId,
      teamId,
      status: 'active',
      title: 'Daily habit',
      dueTime: headDue,
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        rootTaskId: 'habit_root',
        previousTaskId: 'habit_root',
      },
      tracking: {
        trackingIntervals: [{ startAt: Date.UTC(2026, 0, 1, 0, 0, 0) }],
      },
    }

    const { ctx, attentionRows } = makeSeriesCatchUpCtx([completedRoot, activeHead])

    await applyCatchUpDecision(ctx as never, ownerUser, {
      decision: 'do',
      taskId: `habit_root::${overdueOccurrence}`,
      timezone: 'UTC',
      membershipTaskIds: new Set(),
      nowMs: fixedNow,
    })

    expect(updateTask).not.toHaveBeenCalled()
    expect(attentionRows).toHaveLength(1)
    expect(attentionRows[0]).toMatchObject({
      userId,
      attentionTargetKind: 'series',
      attentionTargetId: 'habit_root',
      reason: CATCH_UP_ATTENTION_REASON.do,
    })

    nowSpy.mockRestore()
  })
})

type TableRow = Record<string, unknown> & { _id: string }

/** Ctx with enough tables for the deep interface to resolve teams + placed memberships itself. */
const makeDeepCatchUpCtx = (tables: {
  teams?: TableRow[]
  teamMemberLinks?: TableRow[]
  tasks?: TableRow[]
  taskMemberships?: TableRow[]
}) => {
  const attentionRows: TableRow[] = []
  const taskList = map(tables.tasks ?? [], (task) => ({ ...task }))

  const tableRows = (table: string): TableRow[] => {
    if (table === 'teams') return tables.teams ?? []
    if (table === 'teamMemberLinks') return tables.teamMemberLinks ?? []
    if (table === 'tasks') return taskList
    if (table === 'taskMemberships') return tables.taskMemberships ?? []
    if (table === 'catchUpAttentionStates') return attentionRows
    return []
  }

  const matchIndex = (
    rows: TableRow[],
    indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown,
  ) => {
    const constraints: Array<[string, unknown]> = []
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
    attentionRows,
    ctx: {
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
        get: async (id: string) => find(taskList, (row) => row._id === id) ?? null,
        insert: async (_table: string, doc: Record<string, unknown>) => {
          const id = `att_${attentionRows.length}`
          attentionRows.push({ ...doc, _id: id })
          return id
        },
        patch: async (id: string, patch: Record<string, unknown>) => {
          const row = find(attentionRows, (entry) => entry._id === id)
          if (row) Object.assign(row, patch)
        },
      },
    },
  }
}

describe('applyCatchUpDecisionForUser — deep Decision entry', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const fixedNow = Date.UTC(2026, 0, 15, 12, 0, 0)
  const startOfToday = DateTime.fromMillis(fixedNow, { zone: 'UTC' }).startOf('day').toMillis()

  const orgTeams = [
    { _id: teamId, orgId, name: 'Inbox', memberIds: [userId, delegateId], ownerIds: [] },
    { _id: originTeamId, orgId, name: 'Origin', memberIds: [ownerId], ownerIds: [] },
  ]

  const makeDelegateCtx = () =>
    makeDeepCatchUpCtx({
      teams: orgTeams,
      tasks: [placedDelegateTask],
      taskMemberships: [{ _id: 'mem_placed', taskId: 'shared_task', userId: delegateId, teamId }],
    })

  const makeOwnerCtx = () =>
    makeDeepCatchUpCtx({
      teams: orgTeams,
      tasks: [plainOverdueTask],
    })

  const ownerUser = { _id: userId, catchUpExcludedTeamIds: [] } as never

  const setupMocks = () => {
    vi.spyOn(Date, 'now').mockReturnValue(fixedNow)
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
  }

  it('resolves placed membership itself: delegate do on cross-list share moves overdue due to today', async () => {
    setupMocks()
    const updateTask = vi.spyOn(taskWrite, 'updateForUserInner').mockResolvedValue(placedDelegateTask as never)
    const { ctx, attentionRows } = makeDelegateCtx()

    const result = await applyCatchUpDecisionForUser(ctx as never, delegateUser, {
      orgId,
      decision: 'do',
      taskId: 'shared_task',
      timezone: 'UTC',
      nowMs: fixedNow,
    })

    expect(result.ok).toBe(true)
    expect(updateTask).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ _id: delegateId }),
      expect.objectContaining({
        taskId: 'shared_task',
        dueTime: startOfToday,
      }),
    )
    expect(attentionRows).toHaveLength(1)
    expect(attentionRows[0]).toMatchObject({
      userId: delegateId,
      attentionTargetKind: 'task',
      attentionTargetId: 'shared_task',
      reason: CATCH_UP_ATTENTION_REASON.do,
    })
  })

  it('allows delegate delay on cross-list placed share', async () => {
    setupMocks()
    const updateTask = vi.spyOn(taskWrite, 'updateForUserInner').mockResolvedValue(placedDelegateTask as never)
    const { ctx, attentionRows } = makeDelegateCtx()

    const result = await applyCatchUpDecisionForUser(ctx as never, delegateUser, {
      orgId,
      decision: 'delay',
      taskId: 'shared_task',
      timezone: 'UTC',
      nowMs: fixedNow,
    })

    expect(result.ok).toBe(true)
    expect(updateTask).not.toHaveBeenCalled()
    expect(attentionRows).toHaveLength(1)
    expect(attentionRows[0]).toMatchObject({
      userId: delegateId,
      reason: CATCH_UP_ATTENTION_REASON.delay,
    })
  })

  it('maps delegate done to my-Done instead of task completion', async () => {
    setupMocks()
    const toggleMyDone = vi.spyOn(taskShare, 'toggleMyDoneHandler').mockResolvedValue({ myDoneAt: fixedNow })
    const markCompleted = vi
      .spyOn(taskWrite, 'markAsCompletedForUserInner')
      .mockResolvedValue(placedDelegateTask as never)
    const { ctx } = makeDelegateCtx()

    const result = await applyCatchUpDecisionForUser(ctx as never, delegateUser, {
      orgId,
      decision: 'done',
      taskId: 'shared_task',
      timezone: 'UTC',
      nowMs: fixedNow,
    })

    expect(result.ok).toBe(true)
    expect(toggleMyDone).toHaveBeenCalledWith(
      expect.anything(),
      { taskId: 'shared_task', myDone: true },
      expect.objectContaining({ _id: delegateId }),
    )
    expect(markCompleted).not.toHaveBeenCalled()
  })

  it('denies delegate archive with owner-only error', async () => {
    setupMocks()
    const archiveTask = vi.spyOn(taskWrite, 'archiveForUserInner').mockResolvedValue(placedDelegateTask as never)
    const { ctx } = makeDelegateCtx()

    await expect(
      applyCatchUpDecisionForUser(ctx as never, delegateUser, {
        orgId,
        decision: 'archive',
        taskId: 'shared_task',
        timezone: 'UTC',
        nowMs: fixedNow,
      }),
    ).rejects.toThrow('Archive is owner-only')

    expect(archiveTask).not.toHaveBeenCalled()
  })

  it('denies access when the placement List is excluded from Catch Up', async () => {
    setupMocks()
    const excludedDelegate = { _id: delegateId, catchUpExcludedTeamIds: [teamId] } as never
    const { ctx } = makeDelegateCtx()

    await expect(
      applyCatchUpDecisionForUser(ctx as never, excludedDelegate, {
        orgId,
        decision: 'do',
        taskId: 'shared_task',
        timezone: 'UTC',
        nowMs: fixedNow,
      }),
    ).rejects.toThrow('Access denied')
  })

  it('denies access when the viewer has no ownership and no placed membership', async () => {
    setupMocks()
    const { ctx } = makeDeepCatchUpCtx({
      teams: orgTeams,
      tasks: [placedDelegateTask],
    })

    await expect(
      applyCatchUpDecisionForUser(ctx as never, delegateUser, {
        orgId,
        decision: 'do',
        taskId: 'shared_task',
        timezone: 'UTC',
        nowMs: fixedNow,
      }),
    ).rejects.toThrow('Access denied')
  })

  it('rejects unsupported decisions', async () => {
    setupMocks()
    const { ctx } = makeOwnerCtx()

    await expect(
      applyCatchUpDecisionForUser(ctx as never, ownerUser, {
        orgId,
        decision: 'snooze-forever',
        taskId: 'plain_task',
        timezone: 'UTC',
        nowMs: fixedNow,
      }),
    ).rejects.toThrow('Unsupported decision')
  })

  it('keeps owner do path: moves overdue task to today and writes attention', async () => {
    setupMocks()
    const updateTask = vi.spyOn(taskWrite, 'updateForUserInner').mockResolvedValue(plainOverdueTask as never)
    const { ctx, attentionRows } = makeOwnerCtx()

    const result = await applyCatchUpDecisionForUser(ctx as never, ownerUser, {
      orgId,
      decision: 'do',
      taskId: 'plain_task',
      timezone: 'UTC',
      nowMs: fixedNow,
    })

    expect(result.ok).toBe(true)
    expect(updateTask).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ _id: userId }),
      expect.objectContaining({
        taskId: 'plain_task',
        dueTime: startOfToday,
      }),
    )
    expect(attentionRows[0]).toMatchObject({
      userId,
      reason: CATCH_UP_ATTENTION_REASON.do,
    })
  })

  it('keeps owner done path using markAsCompletedForUserInner', async () => {
    setupMocks()
    const toggleMyDone = vi.spyOn(taskShare, 'toggleMyDoneHandler').mockResolvedValue({ myDoneAt: fixedNow })
    const markCompleted = vi
      .spyOn(taskWrite, 'markAsCompletedForUserInner')
      .mockResolvedValue(plainOverdueTask as never)
    const { ctx } = makeOwnerCtx()

    await applyCatchUpDecisionForUser(ctx as never, ownerUser, {
      orgId,
      decision: 'done',
      taskId: 'plain_task',
      timezone: 'UTC',
      nowMs: fixedNow,
    })

    expect(markCompleted).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ _id: userId }),
      expect.objectContaining({ taskId: 'plain_task' }),
    )
    expect(toggleMyDone).not.toHaveBeenCalled()
  })

  it('keeps owner archive path using archiveForUserInner', async () => {
    setupMocks()
    const archiveTask = vi.spyOn(taskWrite, 'archiveForUserInner').mockResolvedValue(plainOverdueTask as never)
    const { ctx } = makeOwnerCtx()

    const result = await applyCatchUpDecisionForUser(ctx as never, ownerUser, {
      orgId,
      decision: 'archive',
      taskId: 'plain_task',
      timezone: 'UTC',
      nowMs: fixedNow,
    })

    expect(result.ok).toBe(true)
    expect(archiveTask).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ _id: userId }),
      expect.objectContaining({ taskId: 'plain_task' }),
    )
  })
})
