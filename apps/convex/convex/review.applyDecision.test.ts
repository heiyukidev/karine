import { afterEach, describe, expect, it, vi } from 'vitest'
import { every, filter, find, get } from 'lodash'
import * as productAnalytics from './lib/productAnalytics'
import * as taskShare from './lib/taskShare'
import * as taskWrite from './lib/taskWrite'
import { applyReviewDecisionForUser, reviewHiddenAttentionKeys } from './lib/catchUp'
import { executeTaskTool } from './lib/taskToolExecutor'

const DAY_MS = 24 * 60 * 60 * 1000

const ownerId = 'owner_1'
const delegateId = 'delegate_1'
const teamId = 'team_a'
const originTeamId = 'team_origin'
const orgId = 'org_1'

/** Thursday 2026-01-15 12:00 UTC. */
const fixedNow = Date.UTC(2026, 0, 15, 12, 0, 0)

type TableRow = Record<string, unknown> & { _id: string }

const makeReviewCtx = (tables: { tasks: TableRow[]; taskMemberships?: TableRow[] }) => {
  const attentionRows: TableRow[] = []
  const teams = [
    { _id: teamId, orgId, name: 'Inbox', memberIds: [ownerId, delegateId], ownerIds: [] },
    { _id: originTeamId, orgId, name: 'Origin', memberIds: [ownerId], ownerIds: [] },
  ]
  const tableRows = (table: string): TableRow[] => {
    if (table === 'teams') return teams
    if (table === 'tasks') return tables.tasks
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
        get: async (id: string) => find(tables.tasks, (row) => row._id === id) ?? null,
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

const ownerUser = { _id: ownerId, catchUpExcludedTeamIds: [] } as never
const delegateUser = { _id: delegateId, catchUpExcludedTeamIds: [] } as never

const ownedTask = (overrides: Record<string, unknown> = {}): TableRow => ({
  _id: 'task_1',
  ownerId,
  teamId,
  status: 'active',
  title: 'Plain',
  dueTime: Date.UTC(2026, 0, 14, 0, 0, 0),
  ...overrides,
})

const sharedTask: TableRow = {
  _id: 'shared_task',
  ownerId,
  teamId: originTeamId,
  status: 'active',
  title: 'Shared',
  dueTime: Date.UTC(2026, 0, 14, 0, 0, 0),
}

const recurringTask: TableRow = ownedTask({
  _id: 'series_root',
  dueTime: Date.UTC(2026, 0, 14, 8, 0, 0),
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, rootTaskId: 'series_root' },
})

const ownerCtx = (task: TableRow = ownedTask()) => makeReviewCtx({ tasks: [task] })
const delegateCtx = () =>
  makeReviewCtx({
    tasks: [sharedTask],
    taskMemberships: [{ _id: 'mem_placed', taskId: 'shared_task', userId: delegateId, teamId }],
  })

const decide = (
  ctx: unknown,
  user: never,
  args: { kind: string; decision: string; taskId?: string; timezone?: string; date?: string },
) =>
  applyReviewDecisionForUser(ctx as never, user, {
    orgId,
    taskId: 'task_1',
    timezone: 'UTC',
    nowMs: fixedNow,
    ...args,
  })

describe('applyReviewDecisionForUser', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const setup = () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
    return {
      updateTask: vi.spyOn(taskWrite, 'updateForUserInner').mockResolvedValue(null as never),
      archiveTask: vi.spyOn(taskWrite, 'archiveForUserInner').mockResolvedValue(null as never),
      skipSlot: vi.spyOn(taskWrite, 'skipOccurrenceForUserInner').mockResolvedValue(null as never),
      toggleMyDone: vi.spyOn(taskShare, 'toggleMyDoneHandler').mockResolvedValue({ myDoneAt: fixedNow }),
    }
  }

  describe('tomorrow', () => {
    it('moves a day-level start to tomorrow through Task write', async () => {
      const { updateTask } = setup()
      const { ctx, attentionRows } = ownerCtx()

      const result = await decide(ctx, ownerUser, { kind: 'closeOut', decision: 'tomorrow' })

      expect(result.ok).toBe(true)
      expect(updateTask).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ _id: ownerId }), {
        taskId: 'task_1',
        dueTime: Date.UTC(2026, 0, 16, 0, 0, 0),
      })
      expect(attentionRows).toHaveLength(0)
    })

    it('keeps a time-specific clock and the end distance in the user timezone', async () => {
      const { updateTask } = setup()
      const start = Date.UTC(2026, 0, 14, 13, 30, 0) // 08:30 New York
      const { ctx } = ownerCtx(ownedTask({ dueTime: start, endTime: start + 45 * 60 * 1000 }))

      await decide(ctx, ownerUser, { kind: 'closeOut', decision: 'tomorrow', timezone: 'America/New_York' })

      const tomorrowAt0830NewYork = Date.UTC(2026, 0, 16, 13, 30, 0)
      expect(updateTask).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        taskId: 'task_1',
        dueTime: tomorrowAt0830NewYork,
        endTime: tomorrowAt0830NewYork + 45 * 60 * 1000,
      })
    })

    it('sets a No date Task to tomorrow', async () => {
      const { updateTask } = setup()
      const { ctx } = ownerCtx(ownedTask({ dueTime: undefined }))

      const result = await decide(ctx, ownerUser, { kind: 'weeklyReview', decision: 'tomorrow' })

      expect(result).toMatchObject({ ok: true, isLate: false })
      expect(updateTask).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        taskId: 'task_1',
        dueTime: Date.UTC(2026, 0, 16, 0, 0, 0),
      })
    })
  })

  describe('pickDate', () => {
    it('moves a day-level start to the picked local day', async () => {
      const { updateTask } = setup()
      const { ctx } = ownerCtx()

      await decide(ctx, ownerUser, { kind: 'closeOut', decision: 'pickDate', date: '2026-02-03' })

      expect(updateTask).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        taskId: 'task_1',
        dueTime: Date.UTC(2026, 1, 3, 0, 0, 0),
      })
    })

    it('keeps a time-specific clock on the picked day', async () => {
      const { updateTask } = setup()
      const { ctx } = ownerCtx(ownedTask({ dueTime: Date.UTC(2026, 0, 14, 16, 15, 0) }))

      await decide(ctx, ownerUser, { kind: 'closeOut', decision: 'pickDate', date: '2026-02-03' })

      expect(updateTask).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        taskId: 'task_1',
        dueTime: Date.UTC(2026, 1, 3, 16, 15, 0),
      })
    })

    it('refuses without a YYYY-MM-DD date', async () => {
      const { updateTask } = setup()
      const { ctx } = ownerCtx()

      await expect(decide(ctx, ownerUser, { kind: 'closeOut', decision: 'pickDate' })).rejects.toThrow(
        'pickDate needs a date',
      )
      await expect(
        decide(ctx, ownerUser, { kind: 'closeOut', decision: 'pickDate', date: '2026-02-03T10:00' }),
      ).rejects.toThrow('pickDate needs a date')
      expect(updateTask).not.toHaveBeenCalled()
    })
  })

  describe('clearDate', () => {
    it('removes the start and end in Weekly review', async () => {
      const { updateTask } = setup()
      const { ctx } = ownerCtx(ownedTask({ endTime: Date.UTC(2026, 0, 14, 1, 0, 0) }))

      await decide(ctx, ownerUser, { kind: 'weeklyReview', decision: 'clearDate' })

      expect(updateTask).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        taskId: 'task_1',
        dueTime: null,
        endTime: null,
      })
    })

    it('refuses a Task with no start', async () => {
      const { updateTask } = setup()
      const { ctx } = ownerCtx(ownedTask({ dueTime: undefined }))

      await expect(decide(ctx, ownerUser, { kind: 'weeklyReview', decision: 'clearDate' })).rejects.toThrow(
        'Clear date needs a start',
      )
      expect(updateTask).not.toHaveBeenCalled()
    })

    it('gives a No date Task a picked start in Weekly review', async () => {
      const { updateTask } = setup()
      const { ctx } = ownerCtx(ownedTask({ dueTime: undefined }))

      await decide(ctx, ownerUser, { kind: 'weeklyReview', decision: 'pickDate', date: '2026-01-20' })

      expect(updateTask).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        taskId: 'task_1',
        dueTime: Date.UTC(2026, 0, 20, 0, 0, 0),
      })
    })

    it('leaves tomorrow, pick date, keep and skip out of Start the day', async () => {
      const { updateTask } = setup()
      const { ctx } = ownerCtx()

      for (const decision of ['tomorrow', 'pickDate', 'keep', 'skip'] as const) {
        await expect(decide(ctx, ownerUser, { kind: 'startTheDay', decision, date: '2026-02-03' })).rejects.toThrow(
          'Unsupported decision',
        )
      }
      expect(updateTask).not.toHaveBeenCalled()
    })

    it('is not offered in Start the day or Close out', async () => {
      const { updateTask } = setup()
      const { ctx } = ownerCtx()

      await expect(decide(ctx, ownerUser, { kind: 'startTheDay', decision: 'clearDate' })).rejects.toThrow(
        'Unsupported decision',
      )
      await expect(decide(ctx, ownerUser, { kind: 'closeOut', decision: 'clearDate' })).rejects.toThrow(
        'Unsupported decision',
      )
      expect(updateTask).not.toHaveBeenCalled()
    })
  })

  describe('keep', () => {
    it('drops the card with a kind-tagged attention row and no Task change', async () => {
      const { updateTask, archiveTask } = setup()
      const { ctx, attentionRows } = ownerCtx()

      const result = await decide(ctx, ownerUser, { kind: 'closeOut', decision: 'keep' })

      expect(result).toMatchObject({ ok: true, isLate: true })
      expect(updateTask).not.toHaveBeenCalled()
      expect(archiveTask).not.toHaveBeenCalled()
      expect(attentionRows).toHaveLength(1)
      expect(attentionRows[0]).toMatchObject({
        userId: ownerId,
        attentionTargetKind: 'task',
        attentionTargetId: 'task_1',
        reason: 'keep',
        reviewKind: 'closeOut',
        expiresAt: Date.UTC(2026, 0, 16, 9, 0, 0),
      })
    })

    it.each([
      [{ hour: 0, minute: 0 }, Date.UTC(2026, 0, 16, 0, 0, 0)],
      [{ hour: 23, minute: 59 }, Date.UTC(2026, 0, 16, 23, 59, 0)],
    ])('still reads a row expiring at Start the day %o tomorrow as decided today', async (startTheDay, expiresAt) => {
      setup()
      const { ctx, attentionRows } = ownerCtx()
      const user = { _id: ownerId, catchUpExcludedTeamIds: [], reviewTimes: { startTheDay } } as never

      await decide(ctx, user, { kind: 'closeOut', decision: 'keep' })

      expect(attentionRows[0].expiresAt).toBe(expiresAt)
      const window = { nowMs: fixedNow, startOfTomorrow: Date.UTC(2026, 0, 16, 0, 0, 0) }
      const hidden = reviewHiddenAttentionKeys('closeOut', attentionRows as never, window)
      expect(hidden.hiddenLateKeys.size).toBe(1)
      expect(hidden.hiddenStartingTodayKeys.size).toBe(1)
      const nextDay = { nowMs: fixedNow + DAY_MS, startOfTomorrow: window.startOfTomorrow + DAY_MS }
      expect(reviewHiddenAttentionKeys('closeOut', attentionRows as never, nextDay).hiddenLateKeys.size).toBe(0)
    })
  })

  describe('Review kind subsets', () => {
    it('Close out refuses today and delay', async () => {
      setup()
      const { ctx, attentionRows } = ownerCtx()

      await expect(decide(ctx, ownerUser, { kind: 'closeOut', decision: 'today' })).rejects.toThrow(
        'Unsupported decision',
      )
      await expect(decide(ctx, ownerUser, { kind: 'closeOut', decision: 'delay' })).rejects.toThrow(
        'Unsupported decision',
      )
      expect(attentionRows).toHaveLength(0)
    })

    it('reads Catch Up do as Start the day today', async () => {
      const { updateTask } = setup()
      const { ctx, attentionRows } = ownerCtx()

      await decide(ctx, ownerUser, { kind: 'startTheDay', decision: 'do' })

      expect(updateTask).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        taskId: 'task_1',
        dueTime: Date.UTC(2026, 0, 15, 0, 0, 0),
      })
      expect(attentionRows[0]).toMatchObject({ reason: 'do', reviewKind: 'startTheDay' })
    })
  })

  describe('non-Owner', () => {
    it.each([
      ['tomorrow', 'closeOut', undefined],
      ['pickDate', 'closeOut', '2026-02-03'],
      ['clearDate', 'weeklyReview', undefined],
    ])('refuses %s', async (decision, kind, date) => {
      const { updateTask } = setup()
      const { ctx } = delegateCtx()

      await expect(decide(ctx, delegateUser, { kind, decision, date, taskId: 'shared_task' })).rejects.toThrow(
        'Decision is owner-only',
      )
      expect(updateTask).not.toHaveBeenCalled()
    })

    it('refuses archive', async () => {
      const { archiveTask } = setup()
      const { ctx } = delegateCtx()

      await expect(
        decide(ctx, delegateUser, { kind: 'closeOut', decision: 'archive', taskId: 'shared_task' }),
      ).rejects.toThrow('Archive is owner-only')
      expect(archiveTask).not.toHaveBeenCalled()
    })

    it('takes keep, my-Done, and delay', async () => {
      const { updateTask, toggleMyDone } = setup()
      const { ctx, attentionRows } = delegateCtx()

      await decide(ctx, delegateUser, { kind: 'closeOut', decision: 'keep', taskId: 'shared_task' })
      await decide(ctx, delegateUser, { kind: 'startTheDay', decision: 'delay', taskId: 'shared_task' })
      await decide(ctx, delegateUser, { kind: 'closeOut', decision: 'done', taskId: 'shared_task' })

      expect(attentionRows).toHaveLength(1)
      expect(attentionRows[0]).toMatchObject({ userId: delegateId, reason: 'delay', reviewKind: 'startTheDay' })
      expect(toggleMyDone).toHaveBeenCalledWith(
        expect.anything(),
        { taskId: 'shared_task', myDone: true },
        expect.objectContaining({ _id: delegateId }),
      )
      expect(updateTask).not.toHaveBeenCalled()
    })
  })

  describe('Series card', () => {
    it.each([
      ['persisted', 'series_root'],
      ['current open slot', `series_root::${Date.UTC(2026, 0, 15, 8, 0, 0)}`],
    ])('refuses date moves on a %s card', async (_label, taskId) => {
      const { updateTask } = setup()
      const { ctx } = ownerCtx(recurringTask)

      for (const [kind, decision, date] of [
        ['closeOut', 'tomorrow', undefined],
        ['closeOut', 'pickDate', '2026-02-03'],
        ['weeklyReview', 'clearDate', undefined],
      ] as const) {
        await expect(decide(ctx, ownerUser, { kind, decision, date, taskId })).rejects.toThrow(
          'A Series card takes done or skip',
        )
      }
      expect(updateTask).not.toHaveBeenCalled()
    })

    it('takes only done or skip on a Close out Series card', async () => {
      const { updateTask } = setup()
      const { ctx } = ownerCtx(recurringTask)
      const taskId = `series_root::${Date.UTC(2026, 0, 15, 8, 0, 0)}`

      for (const decision of ['keep', 'archive'] as const) {
        await expect(decide(ctx, ownerUser, { kind: 'closeOut', decision, taskId })).rejects.toThrow(
          `A Series card takes done or skip here, not ${decision}`,
        )
      }
      expect(updateTask).not.toHaveBeenCalled()
    })

    it('skips the current open slot', async () => {
      const { skipSlot } = setup()
      const slot = Date.UTC(2026, 0, 15, 8, 0, 0)
      const { ctx } = ownerCtx(recurringTask)

      await decide(ctx, ownerUser, { kind: 'closeOut', decision: 'skip', taskId: `series_root::${slot}` })

      expect(skipSlot).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ _id: ownerId }), {
        taskId: 'series_root',
        occurrenceDueTime: slot,
      })
    })

    it('refuses skip without a current open slot', async () => {
      const { skipSlot } = setup()
      const { ctx } = ownerCtx()

      await expect(decide(ctx, ownerUser, { kind: 'closeOut', decision: 'skip' })).rejects.toThrow(
        'Skip needs a Series current open slot',
      )
      expect(skipSlot).not.toHaveBeenCalled()
    })
  })
})

describe('apply_review_decision by chat', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** The MCP tool host: getByIdAdmin reads the row, the Review write runs the same port the UI calls. */
  const chatCtx = (ctx: ReturnType<typeof makeReviewCtx>['ctx'], user: never) => ({
    runQuery: async (_ref: unknown, args: { taskId: string }) => ctx.db.get(args.taskId),
    runMutation: async (
      _ref: unknown,
      { userId: _userId, ...decisionArgs }: { userId: string } & Parameters<typeof applyReviewDecisionForUser>[2],
    ) => applyReviewDecisionForUser(ctx as never, user, { ...decisionArgs, nowMs: fixedNow }),
  })

  const chat = (
    ctx: ReturnType<typeof makeReviewCtx>['ctx'],
    user: never,
    userId: string,
    teamIds: string[],
    args: object,
  ) =>
    executeTaskTool(
      chatCtx(ctx, user) as never,
      { userId, teamIds },
      'apply_review_decision',
      { orgId, timezone: 'UTC', ...args },
      { scopedTeamId: teamId, orgWideWrites: true },
    )

  it('writes what the Close out stack writes for tomorrow', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
    const updateTask = vi.spyOn(taskWrite, 'updateForUserInner').mockResolvedValue(null as never)
    const { ctx } = ownerCtx()

    const result = await chat(ctx, ownerUser, ownerId, [teamId], {
      kind: 'closeOut',
      decision: 'tomorrow',
      taskId: 'task_1',
    })

    expect(result.ok).toBe(true)
    expect(updateTask).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ _id: ownerId }), {
      taskId: 'task_1',
      dueTime: Date.UTC(2026, 0, 16, 0, 0, 0),
    })
  })

  it('lets a teammate take my-Done and refuses their date move as a plain message', async () => {
    vi.spyOn(productAnalytics, 'scheduleDomainEvent').mockResolvedValue(undefined as never)
    const updateTask = vi.spyOn(taskWrite, 'updateForUserInner').mockResolvedValue(null as never)
    const toggleMyDone = vi.spyOn(taskShare, 'toggleMyDoneHandler').mockResolvedValue({ myDoneAt: fixedNow })
    const { ctx } = delegateCtx()

    const moved = await chat(ctx, delegateUser, delegateId, [teamId], {
      kind: 'closeOut',
      decision: 'tomorrow',
      taskId: 'shared_task',
    })
    const done = await chat(ctx, delegateUser, delegateId, [teamId], {
      kind: 'closeOut',
      decision: 'done',
      taskId: 'shared_task',
    })

    expect(moved).toEqual({
      ok: false,
      message: 'This Task belongs to a teammate: only its Owner can take tomorrow. You can take keep, done.',
    })
    expect(updateTask).not.toHaveBeenCalled()
    expect(done.ok).toBe(true)
    expect(toggleMyDone).toHaveBeenCalledWith(
      expect.anything(),
      { taskId: 'shared_task', myDone: true },
      expect.objectContaining({ _id: delegateId }),
    )
  })
})
