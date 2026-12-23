import { ConvexError } from 'convex/values'
import { describe, expect, it, vi } from 'vitest'
import { internal } from '../_generated/api'
import { executeTaskTool, virtualWindowStartForDueFilter, type TaskToolRunCtx } from './taskToolExecutor'

type RunFake = (ref: unknown, args: Record<string, unknown>) => Promise<unknown>

/** The run ctx a task tool gets, with its queries and mutations answered by fakes that see each reference and args. */
const runCtx = ({ runQuery = vi.fn(), runMutation = vi.fn() }: { runQuery?: RunFake; runMutation?: RunFake }) =>
  ({
    runQuery: async (query, ...args) => await runQuery(query, args[0] ?? {}),
    runMutation: async (mutation, ...args) => await runMutation(mutation, args[0] ?? {}),
  }) satisfies TaskToolRunCtx

describe('executeTaskTool', () => {
  it('defaults list_tasks to active status when asked and status omitted', async () => {
    const runQuery = vi.fn(async () => [])
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    await executeTaskTool(
      ctx,
      auth,
      'list_tasks',
      { teamId: 'team-1' },
      {
        defaultListStatusActive: true,
      },
    )

    expect(runQuery).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        ownerId: 'user-1',
        teamIds: ['team-1'],
        status: 'active',
      }),
    )
  })

  it('does not default list_tasks status for mcp when status omitted', async () => {
    const runQuery = vi.fn(async (_ref: unknown, _args: Record<string, unknown>) => [])
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    await executeTaskTool(ctx, auth, 'list_tasks', { teamId: 'team-1' })

    expect(runQuery).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        ownerId: 'user-1',
        teamIds: ['team-1'],
      }),
    )
    const callArgs = runQuery.mock.calls[0]?.[1] ?? {}
    expect(callArgs.status).toBeUndefined()
  })

  it('lists a single team when orgWideReads is set and teamId is provided', async () => {
    const runQuery = vi.fn(async () => [])
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-inbox', 'team-other'] }

    await executeTaskTool(
      ctx,
      auth,
      'list_tasks',
      { teamId: 'team-inbox', beforeDueDate: 1_700_000_000_000 },
      {
        defaultListStatusActive: true,
        scopedTeamId: 'team-inbox',
        orgWideReads: true,
      },
    )

    expect(runQuery).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        ownerId: 'user-1',
        teamIds: ['team-inbox'],
        status: 'active',
        beforeDueDate: 1_700_000_000_000,
      }),
    )
  })

  it('widens recurring expansion to the local day for a Today-shaped org-wide list', async () => {
    const runQuery = vi.fn(async (_ref: unknown, _args: Record<string, unknown>) => [])
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-inbox'] }
    const localDayEndMs = Date.UTC(2026, 2, 10, 4)
    const spy = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 2, 9, 22, 30))

    try {
      await executeTaskTool(
        ctx,
        auth,
        'list_tasks',
        { teamId: 'team-inbox', beforeDueDate: localDayEndMs },
        {
          defaultListStatusActive: true,
          scopedTeamId: 'team-inbox',
          orgWideReads: true,
          timeZone: 'America/New_York',
        },
      )
    } finally {
      spy.mockRestore()
    }

    const callArgs = runQuery.mock.calls[0]?.[1] ?? {}
    expect(callArgs.virtualWindowStart).toBe(Date.UTC(2026, 2, 9, 4))
    // Persisted overdue tasks must stay unfiltered, so no afterDueDate is invented.
    expect(callArgs.afterDueDate).toBeUndefined()
  })

  it('lists only the scoped team when orgWideReads is absent', async () => {
    const runQuery = vi.fn(async () => [])
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-inbox', 'team-other'] }

    await executeTaskTool(
      ctx,
      auth,
      'list_tasks',
      { teamId: 'team-inbox' },
      {
        defaultListStatusActive: true,
        scopedTeamId: 'team-inbox',
      },
    )

    expect(runQuery).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ teamIds: ['team-inbox'] }))
  })

  it('allows get_task on another org team when orgWideReads is set', async () => {
    const runQuery = vi.fn(async (_ref, args: Record<string, unknown>) => {
      if (args.taskId === 'task-2' && args.userId === undefined) {
        return { _id: 'task-2', teamId: 'team-other' }
      }
      return null
    })
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-active', 'team-other'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'get_task',
      { taskId: 'task-2' },
      {
        scopedTeamId: 'team-active',
        orgWideReads: true,
      },
    )

    expect(result).toEqual({
      ok: true,
      data: {
        _id: 'task-2',
        teamId: 'team-other',
      },
    })
    expect(result).toEqual(
      expect.objectContaining({
        ok: true,
        data: expect.not.objectContaining({
          attachmentContext: expect.anything(),
        }),
      }),
    )
    expect(runQuery).toHaveBeenCalledTimes(1)
  })

  it('splits virtual task ids before getByIdAdmin and keeps occurrence context', async () => {
    const occurrenceDue = 1_700_000_000_000
    const virtualId = `task-root::${occurrenceDue}`
    const runQuery = vi.fn(async (_ref, args: Record<string, unknown>) => {
      if (args.taskId === 'task-root' && args.userId === undefined) {
        return { _id: 'task-root', teamId: 'team-other' }
      }
      return null
    })
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-active', 'team-other'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'get_task',
      { taskId: virtualId },
      {
        scopedTeamId: 'team-active',
        orgWideReads: true,
      },
    )

    expect(runQuery).toHaveBeenCalledTimes(1)
    expect(runQuery).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ taskId: 'task-root' }))
    expect(result).toEqual({
      ok: true,
      data: {
        _id: 'task-root',
        teamId: 'team-other',
        occurrenceDueTime: occurrenceDue,
      },
    })
    expect(result.ok === true && result.data).not.toHaveProperty('attachmentContext')
  })

  it('still denies get_task on a team the user does not belong to under orgWideReads', async () => {
    const runQuery = vi.fn(async () => ({ _id: 'task-2', teamId: 'team-foreign' }))
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-active', 'team-other'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'get_task',
      { taskId: 'task-2' },
      {
        scopedTeamId: 'team-active',
        orgWideReads: true,
      },
    )

    expect(result).toEqual({ ok: false, message: 'Access denied' })
  })

  it('rejects get_task when task team differs from scopedTeamId even if user has both teams', async () => {
    const runQuery = vi.fn(async () => ({ _id: 'task-2', teamId: 'team-other' }))
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-active', 'team-other'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'get_task',
      { taskId: 'task-2' },
      {
        scopedTeamId: 'team-active',
      },
    )

    expect(result).toEqual({ ok: false, message: 'Access denied for this team' })
  })

  it('update_task answers the model with an error when a field has the wrong type', async () => {
    const runQuery = vi.fn(async () => ({ _id: 'task-1', teamId: 'team-1', tagIds: [] }))
    const runMutation = vi.fn()
    const ctx = runCtx({ runQuery, runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(ctx, auth, 'update_task', { taskId: 'task-1', title: 42 })

    expect(result).toEqual({ ok: false, message: 'Invalid update_task arguments: title must be a string' })
    expect(runMutation).not.toHaveBeenCalled()
  })

  it('create_task starts a Recurrence sent without isActive as active', async () => {
    const runMutation = vi.fn(async () => ({ _id: 'task-new' }))
    const ctx = runCtx({ runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    await executeTaskTool(ctx, auth, 'create_task', {
      title: 'Water plants',
      teamId: 'team-1',
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'Europe/Paris' },
    })

    expect(runMutation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ recurrence: { rrule: 'FREQ=DAILY', timezone: 'Europe/Paris', isActive: true } }),
    )
  })

  it('create_task points a paused Recurrence at pause_series', async () => {
    const runMutation = vi.fn()
    const ctx = runCtx({ runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(ctx, auth, 'create_task', {
      title: 'Water plants',
      teamId: 'team-1',
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'Europe/Paris', isActive: false },
    })

    expect(result).toEqual({
      ok: false,
      message: 'A new Recurrence starts active. Create the task, then call pause_series',
    })
    expect(runMutation).not.toHaveBeenCalled()
  })

  it('create_task answers the model with an error when a field has the wrong type', async () => {
    const runMutation = vi.fn()
    const ctx = runCtx({ runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(ctx, auth, 'create_task', { title: 'Nope', teamId: 'team-1', dueTime: 'soon' })

    expect(result).toEqual({ ok: false, message: 'Invalid create_task arguments: dueTime must be a number' })
    expect(runMutation).not.toHaveBeenCalled()
  })

  it('lists across every authorized team when orgWideReads is set and teamId is omitted', async () => {
    const runQuery = vi.fn(async () => [])
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-inbox', 'team-other'] }

    await executeTaskTool(
      ctx,
      auth,
      'list_tasks',
      {},
      {
        defaultListStatusActive: true,
        scopedTeamId: 'team-inbox',
        orgWideReads: true,
      },
    )

    expect(runQuery).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        teamIds: ['team-inbox', 'team-other'],
        status: 'active',
      }),
    )
  })

  it('filters list_teams to orgId when provided', async () => {
    const runQuery = vi.fn(async (_ref, args: Record<string, unknown>) => {
      if (args.id === 'team-a') {
        return { _id: 'team-a', orgId: 'org-1', isActive: true }
      }
      if (args.id === 'team-b') {
        return { _id: 'team-b', orgId: 'org-2', isActive: true }
      }
      return null
    })
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-a', 'team-b'] }

    const result = await executeTaskTool(ctx, auth, 'list_teams', { orgId: 'org-1' })

    expect(result).toEqual({
      ok: true,
      data: [{ _id: 'team-a', orgId: 'org-1', isActive: true }],
    })
  })

  it('list_teams without orgId returns every active membership team', async () => {
    const runQuery = vi.fn(async (_ref, args: Record<string, unknown>) => {
      if (args.id === 'team-a') {
        return { _id: 'team-a', orgId: 'org-1', isActive: true }
      }
      if (args.id === 'team-b') {
        return { _id: 'team-b', orgId: 'org-2', isActive: true }
      }
      return { _id: args.id, isActive: false }
    })
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-a', 'team-b', 'team-inactive'] }

    const result = await executeTaskTool(ctx, auth, 'list_teams', {})

    expect(result).toEqual({
      ok: true,
      data: [
        { _id: 'team-a', orgId: 'org-1', isActive: true },
        { _id: 'team-b', orgId: 'org-2', isActive: true },
      ],
    })
  })

  it('apply_catch_up_decision rejects decisions outside do|delay|done|archive', async () => {
    const runQuery = vi.fn(async () => ({ _id: 'task-1', teamId: 'team-1' }))
    const runMutation = vi.fn(async () => ({ ok: true }))
    const ctx = runCtx({ runQuery, runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'apply_catch_up_decision',
      { orgId: 'org-1', decision: 'skip', taskId: 'task-1', timezone: 'UTC' },
      { scopedTeamId: 'team-1' },
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.message).toMatch(/decision/)
    }
    expect(runMutation).not.toHaveBeenCalled()
  })

  it('apply_review_decision passes kind, decision, and date to review.applyReviewDecisionForUser', async () => {
    const runQuery = vi.fn(async () => ({ _id: 'task-1', teamId: 'team-1', ownerId: 'user-1' }))
    const runMutation = vi.fn(async () => ({ ok: true, isLate: false }))
    const ctx = runCtx({ runQuery, runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'apply_review_decision',
      { orgId: 'org-1', kind: 'closeOut', decision: 'pickDate', taskId: 'task-1', timezone: 'UTC', date: '2026-02-03' },
      { scopedTeamId: 'team-1' },
    )

    expect(result.ok).toBe(true)
    expect(runQuery).not.toHaveBeenCalled()
    expect(runMutation).toHaveBeenCalledWith(internal.review.applyReviewDecisionForUser, {
      userId: 'user-1',
      orgId: 'org-1',
      kind: 'closeOut',
      decision: 'pickDate',
      taskId: 'task-1',
      timezone: 'UTC',
      date: '2026-02-03',
      scope: { teamIds: ['team-1'], scopedTeamId: 'team-1' },
    })
  })

  it('apply_review_decision reads Catch Up do as today', async () => {
    const runQuery = vi.fn(async () => ({ _id: 'task-1', teamId: 'team-1', ownerId: 'user-1' }))
    const runMutation = vi.fn(async () => ({ ok: true, isLate: true }))
    const ctx = runCtx({ runQuery, runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    await executeTaskTool(
      ctx,
      auth,
      'apply_review_decision',
      { orgId: 'org-1', kind: 'startTheDay', decision: 'do', taskId: 'task-1', timezone: 'UTC' },
      { scopedTeamId: 'team-1' },
    )

    expect(runMutation).toHaveBeenCalledWith(
      internal.review.applyReviewDecisionForUser,
      expect.objectContaining({ kind: 'startTheDay', decision: 'today' }),
    )
  })

  it.each([
    [{ kind: 'morning', decision: 'keep' }, /kind/],
    [{ kind: 'closeOut', decision: 'snooze' }, /decision/],
    [{ kind: 'closeOut', decision: 'delay' }, /closeOut offers only/],
    [{ kind: 'closeOut', decision: 'pickDate' }, /date/],
  ])('apply_review_decision rejects %o before writing', async (args, message) => {
    const runQuery = vi.fn(async () => ({ _id: 'task-1', teamId: 'team-1', ownerId: 'user-1' }))
    const runMutation = vi.fn(async () => ({ ok: true }))
    const ctx = runCtx({ runQuery, runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'apply_review_decision',
      { orgId: 'org-1', taskId: 'task-1', timezone: 'UTC', ...args },
      { scopedTeamId: 'team-1' },
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.message).toMatch(message)
    }
    expect(runMutation).not.toHaveBeenCalled()
  })

  it('list_habits reads the Habits ledger through habitLedger.listForUser', async () => {
    const habits = [{ habitId: 'habit-1', title: 'Take a pill', rrule: 'FREQ=DAILY;INTERVAL=1', target: 3, count: 1 }]
    const runQuery = vi.fn(async () => habits)
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(ctx, auth, 'list_habits', { orgId: 'org-1' })

    expect(result).toEqual({ ok: true, data: { habits } })
    expect(runQuery).toHaveBeenCalledWith(internal.habitLedger.listForUser, { userId: 'user-1', orgId: 'org-1' })
  })

  it('edit_habit lowers Take a pill from 3 a day to 1 through habitLedger.editForUser', async () => {
    const runMutation = vi.fn(async () => null)
    const ctx = runCtx({ runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(ctx, auth, 'edit_habit', { habitId: 'habit-1', target: 1 })

    expect(result).toEqual({ ok: true, data: { habitId: 'habit-1' } })
    expect(runMutation).toHaveBeenCalledWith(internal.habitLedger.editForUser, {
      userId: 'user-1',
      habitId: 'habit-1',
      target: 1,
    })
  })

  it('edit_habit turns a period and interval into the Habit rrule', async () => {
    const runMutation = vi.fn(async () => null)
    const ctx = runCtx({ runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    await executeTaskTool(ctx, auth, 'edit_habit', { habitId: 'habit-1', period: 'weekly', interval: 2 })

    expect(runMutation).toHaveBeenCalledWith(internal.habitLedger.editForUser, {
      userId: 'user-1',
      habitId: 'habit-1',
      rrule: 'FREQ=WEEKLY;INTERVAL=2',
    })
  })

  it.each([
    [{ habitId: 'habit-1' }, /at least one/],
    [{ habitId: 'habit-1', target: 0 }, /target/],
    [{ habitId: 'habit-1', target: 1.5 }, /target/],
    [{ habitId: 'habit-1', period: 'hourly' }, /period/],
    [{ habitId: 'habit-1', title: '  ' }, /title/],
    [{ target: 1 }, /habitId/],
    [{ habitId: 'habit-1', interval: 2 }, /interval needs period/],
  ])('edit_habit refuses %o without writing', async (args, message) => {
    const runMutation = vi.fn()
    const ctx = runCtx({ runMutation })

    const result = await executeTaskTool(ctx, { userId: 'user-1', teamIds: [] }, 'edit_habit', args)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toMatch(message)
    expect(runMutation).not.toHaveBeenCalled()
  })

  it('list_review_cards reads one Review kind through review.listReviewCardSummariesForUser', async () => {
    const summaries = {
      kind: 'closeOut',
      lateCount: 1,
      startingTodayCount: 0,
      cards: [{ taskId: 'task-1', title: 'Pay rent', decisions: ['tomorrow', 'pickDate', 'keep', 'done', 'archive'] }],
    }
    const runQuery = vi.fn(async () => summaries)
    const runMutation = vi.fn()
    const ctx = runCtx({ runQuery, runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'list_review_cards',
      { orgId: 'org-1', kind: 'closeOut', timezone: 'Europe/Paris' },
      { scopedTeamId: 'team-1', orgWideReads: true },
    )

    expect(result).toEqual({ ok: true, data: { ...summaries, available: true } })
    expect(runQuery).toHaveBeenCalledWith(internal.review.listReviewCardSummariesForUser, {
      userId: 'user-1',
      orgId: 'org-1',
      timezone: 'Europe/Paris',
      kind: 'closeOut',
    })
    expect(runMutation).not.toHaveBeenCalled()
  })

  it('list_review_cards with taskIds lists only those cards, as a "Let Karine finish" hand-off', async () => {
    const card = (taskId: string, bucket: 'late' | 'startingToday') => ({ taskId, title: taskId, bucket })
    const runQuery = vi.fn(async () => ({
      kind: 'closeOut',
      lateCount: 2,
      startingTodayCount: 1,
      cards: [card('task-a', 'late'), card('task-b', 'late'), card('task-c', 'startingToday')],
    }))
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(ctx, auth, 'list_review_cards', {
      orgId: 'org-1',
      kind: 'closeOut',
      timezone: 'UTC',
      taskIds: ['task-c', 'task-a', 'task-gone'],
    })

    expect(result).toEqual({
      ok: true,
      data: {
        kind: 'closeOut',
        lateCount: 1,
        startingTodayCount: 1,
        cards: [card('task-a', 'late'), card('task-c', 'startingToday')],
        available: true,
      },
    })
  })

  it('list_review_cards rejects taskIds that are not a list of ids', async () => {
    const runQuery = vi.fn()
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(ctx, auth, 'list_review_cards', {
      orgId: 'org-1',
      kind: 'closeOut',
      timezone: 'UTC',
      taskIds: 'task-a',
    })

    expect(result).toEqual({ ok: false, message: 'Invalid list_review_cards arguments: taskIds must be a list' })
    expect(runQuery).not.toHaveBeenCalled()
  })

  it('list_review_cards reads the Weekly review by section through review.listWeeklyReviewCardSummariesForUser', async () => {
    const summaries = {
      kind: 'weeklyReview',
      sections: [
        {
          section: 'noDate',
          label: 'No date',
          total: 1,
          cards: [{ taskId: 'task-1', title: 'Call bank', decisions: ['pickDate', 'keep', 'done', 'archive'] }],
        },
        { section: 'pausedSeries', label: 'Paused Series', total: 0, cards: [] },
      ],
    }
    const runQuery = vi.fn(async () => summaries)
    const runMutation = vi.fn()
    const ctx = runCtx({ runQuery, runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(ctx, auth, 'list_review_cards', {
      orgId: 'org-1',
      kind: 'weeklyReview',
      timezone: 'UTC',
    })

    expect(result).toEqual({ ok: true, data: { ...summaries, available: true } })
    expect(runQuery).toHaveBeenCalledWith(internal.review.listWeeklyReviewCardSummariesForUser, {
      userId: 'user-1',
      orgId: 'org-1',
    })
    expect(runMutation).not.toHaveBeenCalled()
  })

  it('list_review_cards with taskIds scopes Weekly review sections, Paused Series keyed by Series id', async () => {
    const card = (taskId: string) => ({ taskId, title: taskId })
    const runQuery = vi.fn(async () => ({
      kind: 'weeklyReview',
      sections: [
        { section: 'noDate', label: 'No date', total: 20, cards: [card('task-a'), card('task-b')] },
        { section: 'pausedSeries', label: 'Paused Series', total: 2, cards: [card('series-a'), card('series-b')] },
      ],
    }))
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(ctx, auth, 'list_review_cards', {
      orgId: 'org-1',
      kind: 'weeklyReview',
      timezone: 'UTC',
      taskIds: ['series-b', 'task-a', 'task-gone'],
    })

    expect(result).toEqual({
      ok: true,
      data: {
        kind: 'weeklyReview',
        sections: [
          { section: 'noDate', label: 'No date', total: 1, cards: [card('task-a')] },
          { section: 'pausedSeries', label: 'Paused Series', total: 1, cards: [card('series-b')] },
        ],
        available: true,
      },
    })
  })

  it('list_review_cards with taskIds keeps Stale List cards by listId and Missed Habit targets cards by habitId', async () => {
    const runQuery = vi.fn(async () => ({
      kind: 'weeklyReview',
      sections: [
        { section: 'noDate', label: 'No date', total: 1, cards: [{ taskId: 'task-a', title: 'a' }] },
        {
          section: 'staleLists',
          label: 'Stale Lists',
          total: 2,
          cards: [
            { listId: 'team-quiet', title: 'Quiet' },
            { listId: 'team-other', title: 'Other' },
          ],
        },
        {
          section: 'missedHabitTargets',
          label: 'Missed Habit targets',
          total: 2,
          cards: [
            { habitId: 'habit-gym', title: 'Gym' },
            { habitId: 'habit-read', title: 'Read' },
          ],
        },
        { section: 'pausedSeries', label: 'Paused Series', total: 0, cards: [] },
      ],
    }))
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(ctx, auth, 'list_review_cards', {
      orgId: 'org-1',
      kind: 'weeklyReview',
      timezone: 'UTC',
      taskIds: ['team-quiet', 'habit-gym'],
    })

    expect(result).toMatchObject({
      ok: true,
      data: {
        sections: [
          { section: 'noDate', total: 0, cards: [] },
          { section: 'staleLists', total: 1, cards: [{ listId: 'team-quiet' }] },
          { section: 'missedHabitTargets', total: 1, cards: [{ habitId: 'habit-gym' }] },
          { section: 'pausedSeries', total: 0, cards: [] },
        ],
      },
    })
  })

  it.each([
    [{ kind: 'morning' }, /kind/],
    [{ kind: 'closeOut', timezone: '' }, /timezone/],
    [{ kind: 'closeOut', orgId: '' }, /orgId/],
  ])('list_review_cards rejects %o', async (args, message) => {
    const runQuery = vi.fn()
    const ctx = runCtx({ runQuery })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(ctx, auth, 'list_review_cards', { orgId: 'org-1', timezone: 'UTC', ...args })

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.message).toMatch(message)
    }
    expect(runQuery).not.toHaveBeenCalled()
  })

  it('apply_review_decision lets a teammate keep or done a shared Task outside their Lists', async () => {
    const runMutation = vi.fn(async () => ({ ok: true, isLate: true }))
    const ctx = runCtx({ runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'apply_review_decision',
      { orgId: 'org-1', kind: 'closeOut', decision: 'done', taskId: 'shared-1', timezone: 'UTC' },
      { scopedTeamId: 'team-1' },
    )

    expect(result.ok).toBe(true)
    expect(runMutation).toHaveBeenCalledWith(
      internal.review.applyReviewDecisionForUser,
      expect.objectContaining({ kind: 'closeOut', decision: 'done', taskId: 'shared-1' }),
    )
  })

  it.each([
    [
      'a card refusal',
      new ConvexError('This Task belongs to a teammate: only its Owner can take tomorrow. You can take keep, done.'),
      'This Task belongs to a teammate: only its Owner can take tomorrow. You can take keep, done.',
    ],
    [
      'a scope refusal',
      new ConvexError({ kind: 'toolScopeRefusal', message: 'Access denied for this team' }),
      'Access denied for this team',
    ],
  ])('apply_review_decision answers %s from the write in plain words', async (_label, error, message) => {
    const runMutation = vi.fn(async () => {
      throw error
    })
    const ctx = runCtx({ runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'apply_review_decision',
      { orgId: 'org-1', kind: 'closeOut', decision: 'tomorrow', taskId: 'shared-1', timezone: 'UTC' },
      { scopedTeamId: 'team-1' },
    )

    expect(result).toEqual({ ok: false, message })
  })

  it('apply_review_decision returns a refused write as a message instead of throwing', async () => {
    const runQuery = vi.fn(async () => ({ _id: 'shared-1', teamId: 'team-origin', ownerId: 'owner-1' }))
    const runMutation = vi.fn(async () => {
      throw new Error(
        '[CONVEX M(review:applyReviewDecisionForUser)] [Request ID: abc] Server Error\nUncaught Error: Access denied\n    at handler',
      )
    })
    const ctx = runCtx({ runQuery, runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'apply_review_decision',
      { orgId: 'org-1', kind: 'closeOut', decision: 'keep', taskId: 'shared-1', timezone: 'UTC' },
      { scopedTeamId: 'team-1' },
    )

    expect(result).toEqual({ ok: false, message: 'Access denied' })
  })

  it('apply_review_decision decides a Stale List card by listId through review.applyStaleListDecisionForUser', async () => {
    const runQuery = vi.fn()
    const runMutation = vi.fn(async () => ({ ok: true, decision: 'markCollection', listId: 'team-2' }))
    const ctx = runCtx({ runQuery, runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1', 'team-2'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'apply_review_decision',
      { orgId: 'org-1', kind: 'weeklyReview', decision: 'markCollection', listId: 'team-2', timezone: 'UTC' },
      { scopedTeamId: 'team-1', orgWideWrites: true },
    )

    expect(result).toEqual({ ok: true, data: { ok: true, decision: 'markCollection', listId: 'team-2' } })
    expect(runMutation).toHaveBeenCalledWith(internal.review.applyStaleListDecisionForUser, {
      userId: 'user-1',
      orgId: 'org-1',
      listId: 'team-2',
      decision: 'markCollection',
    })
    expect(runQuery).not.toHaveBeenCalled()
  })

  it.each([
    ['another Review kind', { kind: 'closeOut', decision: 'keep', listId: 'team-1' }, /use kind weeklyReview/],
    [
      'a Task decision',
      { kind: 'weeklyReview', decision: 'pickDate', listId: 'team-1' },
      /Stale List card takes one of/,
    ],
    ['a List outside the user Lists', { kind: 'weeklyReview', decision: 'open', listId: 'team-9' }, /Access denied/],
  ])('apply_review_decision refuses a Stale List card with %s before writing', async (_label, args, message) => {
    const runMutation = vi.fn()
    const ctx = runCtx({ runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'apply_review_decision',
      { orgId: 'org-1', timezone: 'UTC', ...args },
      { scopedTeamId: 'team-1' },
    )

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toMatch(message)
    expect(runMutation).not.toHaveBeenCalled()
  })

  it("apply_review_decision returns a non-owner's refused Stale List archive in plain words", async () => {
    const runMutation = vi.fn(async () => {
      throw new Error(
        '[CONVEX M(review:applyStaleListDecisionForUser)] Server Error\nUncaught Error: Only the List owner can archive this List\n    at handler',
      )
    })
    const ctx = runCtx({ runMutation })
    const auth = { userId: 'user-1', teamIds: ['team-1'] }

    const result = await executeTaskTool(
      ctx,
      auth,
      'apply_review_decision',
      { orgId: 'org-1', kind: 'weeklyReview', decision: 'archive', listId: 'team-1', timezone: 'UTC' },
      { scopedTeamId: 'team-1' },
    )

    expect(result).toEqual({ ok: false, message: 'Only the List owner can archive this List' })
  })
})

describe('executeTaskTool bulk Task writes', () => {
  const auth = { userId: 'user-1', teamIds: ['team-1', 'team-2'] }
  const scope = { teamIds: ['team-1', 'team-2'] }
  const tags: Record<string, { _id: string; teamId: string }> = {
    'tag-new': { _id: 'tag-new', teamId: 'team-2' },
    'tag-elsewhere': { _id: 'tag-elsewhere', teamId: 'team-9' },
  }
  const fakeQuery = async (_ref: unknown, args: Record<string, unknown>) => tags[args.id as string] ?? null

  it('move_tasks moves each Task to the List once, a Series slot as its Series, in one mutation', async () => {
    const runMutation = vi.fn(async (_ref: unknown, args: Record<string, unknown>) => ({
      updated: (args.taskIds as string[]).length,
      taskIds: args.taskIds,
    }))
    const result = await executeTaskTool(runCtx({ runQuery: fakeQuery, runMutation }), auth, 'move_tasks', {
      taskIds: ['task-1', 'task-2', 'task-1::1700000000000'],
      teamId: 'team-2',
    })

    expect(result).toEqual({ ok: true, data: { updated: 2, taskIds: ['task-1', 'task-2'] } })
    expect(runMutation).toHaveBeenCalledTimes(1)
    expect(runMutation).toHaveBeenCalledWith(internal.tasks.bulkUpdateForUser, {
      userId: 'user-1',
      taskIds: ['task-1', 'task-2'],
      teamId: 'team-2',
      taskWriteOrigin: 'mcp',
      scope,
    })
  })

  it('move_tasks needs a teamId', async () => {
    const runMutation = vi.fn()
    const result = await executeTaskTool(runCtx({ runMutation }), auth, 'move_tasks', { taskIds: ['task-1'] })

    expect(result).toEqual({ ok: false, message: 'teamId is required' })
    expect(runMutation).not.toHaveBeenCalled()
  })

  it('update_tasks hands the bulk write the Tags to add and remove, and the List to move to', async () => {
    const runMutation = vi.fn(async () => null)
    const result = await executeTaskTool(runCtx({ runQuery: fakeQuery, runMutation }), auth, 'update_tasks', {
      taskIds: ['task-1', 'task-2'],
      addTagIds: ['tag-new'],
      removeTagIds: ['tag-old'],
      teamId: 'team-2',
    })

    expect(result.ok).toBe(true)
    expect(runMutation).toHaveBeenCalledWith(internal.tasks.bulkUpdateForUser, {
      userId: 'user-1',
      taskIds: ['task-1', 'task-2'],
      teamId: 'team-2',
      addTagIds: ['tag-new'],
      removeTagIds: ['tag-old'],
      taskWriteOrigin: 'mcp',
      scope,
    })
  })

  it('update_tasks refuses a Tag on a List the caller does not reach, before any write', async () => {
    const runMutation = vi.fn()
    const result = await executeTaskTool(runCtx({ runQuery: fakeQuery, runMutation }), auth, 'update_tasks', {
      taskIds: ['task-1'],
      addTagIds: ['tag-elsewhere'],
    })

    expect(result).toEqual({ ok: false, message: 'Access denied for this team (tag tag-elsewhere)' })
    expect(runMutation).not.toHaveBeenCalled()
  })

  it('update_tasks refuses a call with nothing to change', async () => {
    const result = await executeTaskTool(runCtx({}), auth, 'update_tasks', { taskIds: ['task-1'] })

    expect(result).toEqual({ ok: false, message: 'Nothing to change: pass teamId, addTagIds or removeTagIds' })
  })

  it('update_tasks refuses more Tasks than one call takes', async () => {
    const taskIds = Array.from({ length: 101 }, (_, i) => `task-${i}`)
    const result = await executeTaskTool(runCtx({}), auth, 'update_tasks', { taskIds, teamId: 'team-2' })

    expect(result).toEqual({ ok: false, message: 'At most 100 taskIds per call' })
  })

  it('update_tasks refuses more Tags than one call takes, before reading any', async () => {
    const runQuery = vi.fn()
    const addTagIds = Array.from({ length: 101 }, (_, i) => `tag-${i}`)
    const result = await executeTaskTool(runCtx({ runQuery }), auth, 'update_tasks', { taskIds: ['task-1'], addTagIds })

    expect(result).toEqual({ ok: false, message: 'At most 100 addTagIds and removeTagIds per call' })
    expect(runQuery).not.toHaveBeenCalled()
  })

  it("answers with the bulk write's refusal instead of throwing", async () => {
    const message = 'Access denied for this team (task task-2); no Task was changed'
    const runMutation = vi.fn(async () => {
      throw new ConvexError({ kind: 'toolScopeRefusal', message })
    })
    const result = await executeTaskTool(runCtx({ runMutation }), auth, 'move_tasks', {
      taskIds: ['task-1', 'task-2'],
      teamId: 'team-2',
    })

    expect(result).toEqual({ ok: false, message })
  })
})

describe('executeTaskTool arg mapping', () => {
  const auth = { userId: 'user-1', teamIds: ['team-1', 'team-2'] }
  /** A turn scoped to team-1: every write carries this scope into its mutation. */
  const scope = { teamIds: ['team-1', 'team-2'], scopedTeamId: 'team-1' }
  const slot = 'root-task::1700000000000'
  const slotIds = { taskId: 'root-task', occurrenceDueTime: 1_700_000_000_000 }

  const run = async (name: string, args: Record<string, unknown>, options: Record<string, unknown> = {}) => {
    const runQuery = vi.fn()
    const runMutation = vi.fn(async () => ({ written: true }))
    const result = await executeTaskTool(runCtx({ runQuery, runMutation }), auth, name, args, {
      scopedTeamId: 'team-1',
      ...options,
    })
    return { result, runQuery, runMutation }
  }

  it.each([
    ['complete_task', { taskId: slot }, internal.tasks.markAsCompletedForUser, { userId: 'user-1', ...slotIds }],
    ['delete_task', { taskId: slot }, internal.tasks.archiveForUser, { userId: 'user-1', ...slotIds }],
    ['uncomplete_task', { taskId: slot }, internal.tasks.uncompleteForUser, { userId: 'user-1', ...slotIds }],
    ['skip_occurrence', { taskId: slot }, internal.tasks.skipOccurrenceForUser, { userId: 'user-1', ...slotIds }],
    ['hard_delete_task', { taskId: slot }, internal.tasks.deleteForUser, { userId: 'user-1', ...slotIds }],
    ['unarchive_task', { taskId: slot }, internal.tasks.unarchiveForUser, { userId: 'user-1', taskId: 'root-task' }],
    ['pause_series', { taskId: slot }, internal.tasks.pauseSeriesForUser, { userId: 'user-1', taskId: 'root-task' }],
    [
      'reenable_series',
      { taskId: slot },
      internal.tasks.reenableSeriesForUser,
      { userId: 'user-1', taskId: 'root-task' },
    ],
    [
      'update_task',
      { taskId: slot, title: 'Renamed', tagIds: ['tag-1'], teamId: ' team-1 ', recurrence: null, updateAllNext: true },
      internal.tasks.updateForUser,
      {
        userId: 'user-1',
        ...slotIds,
        title: 'Renamed',
        tagIds: ['tag-1'],
        teamId: 'team-1',
        recurrence: null,
        updateAllNext: true,
        taskWriteOrigin: 'mcp',
      },
    ],
    [
      'create_task',
      {
        title: 'Water plants',
        teamId: 'team-1',
        tagIds: ['tag-1'],
        recurrence: { rrule: 'FREQ=DAILY', timezone: 'Europe/Paris' },
        attachmentStorageIds: ['storage-1'],
        timezone: 'America/New_York',
      },
      internal.tasks.createForUser,
      {
        userId: 'user-1',
        title: 'Water plants',
        teamId: 'team-1',
        tagIds: ['tag-1'],
        recurrence: { rrule: 'FREQ=DAILY', timezone: 'Europe/Paris', isActive: true },
        attachmentStorageIds: ['storage-1'],
        timezone: 'America/New_York',
        taskWriteOrigin: 'mcp',
      },
    ],
    [
      'apply_catch_up_decision',
      { orgId: ' org-1 ', decision: 'done', taskId: slot, timezone: 'Europe/Paris' },
      internal.catchUp.applyCatchUpDecisionForUser,
      { userId: 'user-1', orgId: 'org-1', decision: 'done', taskId: slot, timezone: 'Europe/Paris' },
    ],
    [
      'share_task',
      { taskId: slot, contactId: 'contact-1' },
      internal.taskSharing.shareToContactForUser,
      { userId: 'user-1', taskId: 'root-task', contactId: 'contact-1' },
    ],
    [
      'unshare_task',
      { taskId: slot, contactId: 'contact-1' },
      internal.taskSharing.unshareFromContactForUser,
      { userId: 'user-1', taskId: 'root-task', contactId: 'contact-1' },
    ],
    [
      'place_task',
      { taskId: slot, teamId: 'team-1' },
      internal.taskSharing.placeMembershipForUser,
      { userId: 'user-1', taskId: 'root-task', teamId: 'team-1' },
    ],
    [
      'toggle_my_done',
      { taskId: slot, myDone: true },
      internal.taskSharing.toggleMyDoneForUser,
      { userId: 'user-1', taskId: 'root-task', myDone: true },
    ],
    [
      'add_task_attachments',
      { taskId: slot, storageIds: ['storage-1'] },
      internal.tasks.addAttachmentsForUser,
      { userId: 'user-1', taskId: 'root-task', storageIds: ['storage-1'] },
    ],
    [
      'remove_task_attachment',
      { taskId: slot, attachmentId: 'attachment-1' },
      internal.tasks.removeAttachmentForUser,
      { userId: 'user-1', taskId: 'root-task', attachmentId: 'attachment-1' },
    ],
    [
      'create_tag',
      { title: 'home', teamId: 'team-1' },
      internal.tags.createForUser,
      { userId: 'user-1', teamId: 'team-1', title: 'home', color: '#808080' },
    ],
    [
      'update_tag',
      { tagId: 'tag-1', color: '#000000' },
      internal.tags.updateForUser,
      { userId: 'user-1', tagId: 'tag-1', color: '#000000' },
    ],
    ['archive_tag', { tagId: 'tag-1' }, internal.tags.archiveForUser, { userId: 'user-1', tagId: 'tag-1' }],
    ['delete_tag', { tagId: 'tag-1' }, internal.tags.deleteForUser, { userId: 'user-1', tagId: 'tag-1' }],
    [
      'update_team',
      { teamId: 'team-1', name: ' Home ' },
      internal.teams.renameForUser,
      { userId: 'user-1', teamId: 'team-1', name: 'Home' },
    ],
    ['archive_team', { teamId: 'team-1' }, internal.teams.archiveForUser, { userId: 'user-1', teamId: 'team-1' }],
    ['unarchive_team', { teamId: 'team-1' }, internal.teams.unarchiveForUser, { userId: 'user-1', teamId: 'team-1' }],
    ['delete_team', { teamId: 'team-1' }, internal.teams.deleteForUser, { userId: 'user-1', teamId: 'team-1' }],
  ] as const)('%s is one scoped write with the parsed args', async (name, args, mutation, expected) => {
    const { result, runQuery, runMutation } = await run(name, args)

    expect(result).toEqual({ ok: true, data: { written: true } })
    expect(runQuery).not.toHaveBeenCalled()
    expect(runMutation).toHaveBeenCalledTimes(1)
    expect(runMutation).toHaveBeenCalledWith(mutation, { ...expected, scope })
  })

  it('drops the turn List from the scope under orgWideWrites', async () => {
    const { runMutation } = await run('complete_task', { taskId: 'task-1' }, { orgWideWrites: true })

    expect(runMutation).toHaveBeenCalledWith(internal.tasks.markAsCompletedForUser, {
      userId: 'user-1',
      taskId: 'task-1',
      scope: { teamIds: ['team-1', 'team-2'] },
    })
  })

  it("create_task takes the turn's zone over the one the tool was sent", async () => {
    const { runMutation } = await run(
      'create_task',
      { title: 'Call mum tomorrow', teamId: 'team-1', timezone: 'America/New_York' },
      { timeZone: 'Europe/Paris' },
    )

    expect(runMutation).toHaveBeenCalledWith(
      internal.tasks.createForUser,
      expect.objectContaining({ title: 'Call mum tomorrow', timezone: 'Europe/Paris' }),
    )
  })

  it("answers with the write's scope refusal instead of throwing", async () => {
    const runMutation = vi.fn(async () => {
      throw new ConvexError({ kind: 'toolScopeRefusal', message: 'Access denied for this team' })
    })

    const result = await executeTaskTool(
      runCtx({ runMutation }),
      auth,
      'update_task',
      { taskId: 'task-2', title: 'Nope' },
      { scopedTeamId: 'team-1' },
    )

    expect(result).toEqual({ ok: false, message: 'Access denied for this team' })
  })

  it('throws any other write failure as before', async () => {
    const runMutation = vi.fn(async () => {
      throw new Error('boom')
    })

    await expect(executeTaskTool(runCtx({ runMutation }), auth, 'delete_task', { taskId: 'task-1' })).rejects.toThrow(
      'boom',
    )
  })

  it('says which required arg is missing before any write', async () => {
    const { result, runMutation } = await run('toggle_my_done', { taskId: 'task-1' })

    expect(result).toEqual({ ok: false, message: 'myDone is required' })
    expect(runMutation).not.toHaveBeenCalled()
  })

  it('get_task reads the Series and refuses a Task outside the turn List', async () => {
    const runQuery = vi.fn(async () => ({ _id: 'root-task', teamId: 'team-2' }))

    const result = await executeTaskTool(
      runCtx({ runQuery }),
      auth,
      'get_task',
      { taskId: slot },
      {
        scopedTeamId: 'team-1',
      },
    )

    expect(runQuery).toHaveBeenCalledWith(internal.tasks.getByIdAdmin, { taskId: 'root-task' })
    expect(result).toEqual({ ok: false, message: 'Access denied for this team' })
  })
})

describe('virtualWindowStartForDueFilter', () => {
  const nowMs = Date.UTC(2026, 2, 9, 22, 30)
  const localDayEnd = Date.UTC(2026, 2, 10, 4)

  it('widens the window only for Today-shaped org-wide reads', () => {
    const base = { orgWideReads: true, beforeDueDate: localDayEnd, timeZone: 'America/New_York', nowMs }

    expect(virtualWindowStartForDueFilter(base)).toBe(Date.UTC(2026, 2, 9, 4))
    expect(virtualWindowStartForDueFilter({ ...base, orgWideReads: false })).toBeUndefined()
    expect(virtualWindowStartForDueFilter({ ...base, afterDueDate: localDayEnd - 86_400_000 })).toBeUndefined()
    expect(virtualWindowStartForDueFilter({ ...base, beforeDueDate: undefined })).toBeUndefined()
  })

  it('leaves multi-day and past due filters on the server default window', () => {
    const base = { orgWideReads: true, timeZone: 'America/New_York', nowMs }

    // "Due before Friday" is days out, so shrinking the expansion window would hide occurrences.
    expect(virtualWindowStartForDueFilter({ ...base, beforeDueDate: nowMs + 4 * 86_400_000 })).toBeUndefined()
    expect(virtualWindowStartForDueFilter({ ...base, beforeDueDate: nowMs + 49 * 3_600_000 })).toBeUndefined()
    // Overdue-only asks end in the past; expanding yesterday's slots is not what the Overdue view shows.
    expect(virtualWindowStartForDueFilter({ ...base, beforeDueDate: nowMs - 3_600_000 })).toBeUndefined()
  })

  it('places the window on the local calendar day across DST transitions', () => {
    // 2026-03-08 is a 23h spring-forward day in New York: local day end is 04:00Z, start is 05:00Z the prior date.
    const dstDayEnd = Date.UTC(2026, 2, 9, 4)
    expect(
      virtualWindowStartForDueFilter({
        orgWideReads: true,
        beforeDueDate: dstDayEnd,
        timeZone: 'America/New_York',
        nowMs: Date.UTC(2026, 2, 8, 20),
      }),
    ).toBe(Date.UTC(2026, 2, 8, 5))
  })

  it('falls back to a fixed lookback when the zone is missing or unusable', () => {
    const base = { orgWideReads: true, beforeDueDate: localDayEnd, nowMs }
    const fallback = localDayEnd - 36 * 3_600_000

    expect(virtualWindowStartForDueFilter(base)).toBe(fallback)
    expect(virtualWindowStartForDueFilter({ ...base, timeZone: 'Mars/Olympus_Mons' })).toBe(fallback)
  })
})
