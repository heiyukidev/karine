import { describe, expect, it, vi } from 'vitest'
import { find, map } from 'lodash'
import { createMultiTableMockCtx } from '../tasks.interactions.fixture.test'
import { summarizeWeeklyReviewCards } from './reviewCardSummary'
import { executeTaskTool } from './taskToolExecutor'
import { emptyWeeklyReviewCards } from './weeklyReview'
import { applyMissedHabitTargetDecision, loadMissedHabitTargetCards, missedHabitTargetCard } from './missedHabitTargets'

const TZ = 'Africa/Tunis'
const ORG = 'org_1'
const OTHER_ORG = 'org_2'
const VIEWER = 'user_viewer'
const OTHER = 'user_other'

/** Wall-clock time in Tunis (UTC+1, no DST). */
const tunis = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  Date.UTC(year, month - 1, day, hour - 1, minute)

/** Wednesday 28 October 2026, 10:00 in Tunis: in the ISO week of Monday 26 October. */
const NOW = tunis(2026, 10, 28, 10)
const LONG_AGO = Date.UTC(2024, 0, 1)

type HabitRow = {
  _id: string
  _creationTime: number
  ownerId: string
  orgId: string
  title: string
  rrule: string
  target: number
  timezone: string
  phase: 'active' | 'ended' | 'archived'
}

type CheckRow = {
  _id: string
  _creationTime: number
  habitId: string
  at: number
  source: { kind: 'done' }
  reversedAt?: number
}

const habit = (_id: string, rrule: string, target: number, overrides: Partial<HabitRow> = {}): HabitRow => ({
  _id,
  _creationTime: LONG_AGO,
  ownerId: VIEWER,
  orgId: ORG,
  title: _id,
  rrule,
  target,
  timezone: TZ,
  phase: 'active',
  ...overrides,
})

let checkSeq = 0
const check = (habitId: string, at: number, reversedAt?: number): CheckRow => ({
  _id: `check_${(checkSeq += 1)}`,
  _creationTime: at,
  habitId,
  at,
  source: { kind: 'done' },
  ...(reversedAt !== undefined ? { reversedAt } : {}),
})

const card = (row: HabitRow, checks: CheckRow[], nowMs = NOW) =>
  missedHabitTargetCard(row as never, checks as never, nowMs)

describe('Missed Habit targets: the last finished calendar period per RRULE', () => {
  it('daily: yesterday, local day in the Habit timezone', () => {
    const water = habit('water', 'FREQ=DAILY;INTERVAL=1', 3)
    const checks = [
      check('water', tunis(2026, 10, 27, 0, 0)),
      check('water', tunis(2026, 10, 27, 23, 59)),
      check('water', tunis(2026, 10, 26, 23, 59)),
      check('water', tunis(2026, 10, 28, 0, 0)),
    ]

    expect(card(water, checks)).toEqual({
      _id: 'water',
      title: 'water',
      rrule: 'FREQ=DAILY;INTERVAL=1',
      timezone: TZ,
      count: 2,
      target: 3,
      periodStartMs: tunis(2026, 10, 27),
      periodEndMs: tunis(2026, 10, 28) - 1,
    })
  })

  it('weekly: the ISO week Monday 19 to Sunday 25 October', () => {
    const gym = habit('gym', 'FREQ=WEEKLY;INTERVAL=1', 3)
    const checks = [
      check('gym', tunis(2026, 10, 19, 7)),
      check('gym', tunis(2026, 10, 25, 22)),
      check('gym', tunis(2026, 10, 26, 7)),
      check('gym', tunis(2026, 10, 18, 22)),
    ]

    expect(card(gym, checks)).toMatchObject({
      count: 2,
      target: 3,
      periodStartMs: tunis(2026, 10, 19),
      periodEndMs: tunis(2026, 10, 26) - 1,
    })
  })

  it('monthly: September', () => {
    const budget = habit('budget', 'FREQ=MONTHLY;INTERVAL=1', 2)
    const checks = [check('budget', tunis(2026, 9, 30, 23)), check('budget', tunis(2026, 10, 1, 9))]

    expect(card(budget, checks)).toMatchObject({
      count: 1,
      target: 2,
      periodStartMs: tunis(2026, 9, 1),
      periodEndMs: tunis(2026, 10, 1) - 1,
    })
  })

  it('quarter (monthly, interval 3): July to September', () => {
    const dentist = habit('dentist', 'FREQ=MONTHLY;INTERVAL=3', 1)
    const checks = [check('dentist', tunis(2026, 6, 30, 12)), check('dentist', tunis(2026, 10, 2, 12))]

    expect(card(dentist, checks)).toMatchObject({
      count: 0,
      target: 1,
      periodStartMs: tunis(2026, 7, 1),
      periodEndMs: tunis(2026, 10, 1) - 1,
    })
  })

  it('yearly: 2025', () => {
    const books = habit('books', 'FREQ=YEARLY;INTERVAL=1', 12)
    const checks = [
      check('books', tunis(2025, 1, 1, 0)),
      check('books', tunis(2025, 12, 31, 23)),
      check('books', tunis(2026, 1, 1)),
    ]

    expect(card(books, checks)).toMatchObject({
      count: 2,
      target: 12,
      periodStartMs: tunis(2025, 1, 1),
      periodEndMs: tunis(2026, 1, 1) - 1,
    })
  })

  it('reads the period in the Habit timezone, not UTC', () => {
    const la = habit('la', 'FREQ=DAILY;INTERVAL=1', 1, { timezone: 'America/Los_Angeles' })
    // 27 October 23:30 in Los Angeles is already 28 October in UTC.
    const lateLocal = Date.UTC(2026, 9, 28, 6, 30)
    const nowLa = Date.UTC(2026, 9, 28, 17, 0)

    expect(card(la, [check('la', lateLocal)], nowLa)).toBeUndefined()
    expect(card({ ...la, timezone: 'UTC' }, [check('la', lateLocal)], nowLa)).toMatchObject({ count: 0 })
  })

  it('has no card for a Habit that met its target, and checks past the target still count', () => {
    const gym = habit('gym', 'FREQ=WEEKLY;INTERVAL=1', 2)
    const met = [check('gym', tunis(2026, 10, 20, 7)), check('gym', tunis(2026, 10, 22, 7))]
    const over = [...met, check('gym', tunis(2026, 10, 24, 7))]

    expect(card(gym, met)).toBeUndefined()
    expect(card(gym, over)).toBeUndefined()
  })

  it('does not count a reversed check', () => {
    const gym = habit('gym', 'FREQ=WEEKLY;INTERVAL=1', 2)
    const checks = [check('gym', tunis(2026, 10, 20, 7)), check('gym', tunis(2026, 10, 22, 7), tunis(2026, 10, 22, 8))]

    expect(card(gym, checks)).toMatchObject({ count: 1, target: 2 })
  })

  it('never has a card for an Ended or archived Habit, or one created after the period started', () => {
    const rrule = 'FREQ=WEEKLY;INTERVAL=1'

    expect(card(habit('ended', rrule, 2, { phase: 'ended' }), [])).toBeUndefined()
    expect(card(habit('archived', rrule, 2, { phase: 'archived' }), [])).toBeUndefined()
    expect(card(habit('new', rrule, 2, { _creationTime: tunis(2026, 10, 21, 9) }), [])).toBeUndefined()
    expect(card(habit('from_start', rrule, 2, { _creationTime: tunis(2026, 10, 19) }), [])).toMatchObject({ count: 0 })
  })
})

const household = (habits: HabitRow[], checks: CheckRow[] = []) =>
  createMultiTableMockCtx({
    users: [
      { _id: VIEWER, clerkId: 'clerk_viewer' },
      { _id: OTHER, clerkId: 'clerk_other' },
    ],
    teams: [
      { _id: 'team_a', memberIds: [VIEWER, OTHER], ownerIds: [], orgId: ORG },
      { _id: 'team_b', memberIds: [OTHER], ownerIds: [], orgId: OTHER_ORG },
    ],
    teamMemberLinks: [],
    habits,
    habitChecks: checks,
  }) as any

describe('loadMissedHabitTargetCards', () => {
  it("takes only the viewer's active Habits in the org, oldest first, each with its own period", async () => {
    const ctx = household(
      [
        habit('gym', 'FREQ=WEEKLY;INTERVAL=1', 3, { _creationTime: 2 }),
        habit('water', 'FREQ=DAILY;INTERVAL=1', 2, { _creationTime: 1 }),
        habit('met', 'FREQ=DAILY;INTERVAL=1', 1, { _creationTime: 3 }),
        habit('ended', 'FREQ=DAILY;INTERVAL=1', 1, { phase: 'ended' }),
        habit('archived', 'FREQ=DAILY;INTERVAL=1', 1, { phase: 'archived' }),
        habit('theirs', 'FREQ=DAILY;INTERVAL=1', 1, { ownerId: OTHER }),
        habit('other_org', 'FREQ=DAILY;INTERVAL=1', 1, { orgId: OTHER_ORG }),
      ],
      [check('gym', tunis(2026, 10, 20, 7)), check('met', tunis(2026, 10, 27, 9))],
    )
    const viewer = ctx._data.users[0]

    const { cards, total } = await loadMissedHabitTargetCards(ctx, { user: viewer, orgId: ORG, nowMs: NOW })

    expect(total).toBe(2)
    expect(map(cards, (row) => [row._id, row.count, row.target])).toEqual([
      ['water', 0, 2],
      ['gym', 1, 3],
    ])
  })

  it('shows nothing in an org the viewer does not belong to', async () => {
    const ctx = household([habit('stray', 'FREQ=DAILY;INTERVAL=1', 1, { orgId: OTHER_ORG })])
    const viewer = ctx._data.users[0]

    expect(await loadMissedHabitTargetCards(ctx, { user: viewer, orgId: OTHER_ORG, nowMs: NOW })).toEqual({
      cards: [],
      total: 0,
    })
  })
})

describe('Missed Habit targets summary for MCP', () => {
  it('lists the section between Stale Lists and Paused Series with n of target and the period days', () => {
    const gym = card(habit('gym', 'FREQ=WEEKLY;INTERVAL=1', 3), [check('gym', tunis(2026, 10, 20, 7))])!
    const once = card(habit('once', 'FREQ=WEEKLY;INTERVAL=1', 1), [])!

    const summary = summarizeWeeklyReviewCards(emptyWeeklyReviewCards([], { cards: [gym, once], total: 2 }), {
      viewerUserId: VIEWER,
    })

    expect(map(summary.sections, 'section')).toEqual(['noDate', 'staleLists', 'missedHabitTargets', 'pausedSeries'])
    expect(summary.sections[2]).toEqual({
      section: 'missedHabitTargets',
      label: 'Missed Habit targets',
      total: 2,
      cards: [
        {
          habitId: 'gym',
          title: 'gym',
          section: 'missedHabitTargets',
          count: 1,
          target: 3,
          periodStart: '2026-10-19',
          periodEnd: '2026-10-25',
          decisions: ['keep', 'lowerTarget', 'end'],
        },
        expect.objectContaining({ habitId: 'once', count: 0, target: 1, decisions: ['keep', 'end'] }),
      ],
    })
  })
})

describe('applyMissedHabitTargetDecision', () => {
  const setup = (overrides: Partial<HabitRow> = {}) => {
    const ctx = household([habit('gym', 'FREQ=WEEKLY;INTERVAL=1', 3, overrides)])
    const row = () => find(ctx._data.habits, { _id: 'gym' })
    return { ctx, viewer: ctx._data.users[0], other: ctx._data.users[1], row }
  }

  it('keep writes nothing', async () => {
    const { ctx, viewer, row } = setup()

    await expect(
      applyMissedHabitTargetDecision(ctx, viewer, { orgId: ORG, habitId: 'gym' as never, decision: 'keep' }),
    ).resolves.toEqual({ ok: true, habitId: 'gym', decision: 'keep' })
    expect(row()).toMatchObject({ target: 3, phase: 'active' })
  })

  it('lower target edits the target through the Habit edit', async () => {
    const { ctx, viewer, row } = setup()

    await applyMissedHabitTargetDecision(ctx, viewer, {
      orgId: ORG,
      habitId: 'gym' as never,
      decision: 'lowerTarget',
      target: 2,
    })

    expect(row()).toMatchObject({ target: 2, phase: 'active' })
  })

  it('refuses a target that is not lower, or missing', async () => {
    const { ctx, viewer, row } = setup()
    const lower = (target?: number) =>
      applyMissedHabitTargetDecision(ctx, viewer, {
        orgId: ORG,
        habitId: 'gym' as never,
        decision: 'lowerTarget',
        ...(target !== undefined ? { target } : {}),
      })

    await expect(lower(3)).rejects.toMatchObject({ data: 'The new target must be lower than 3' })
    await expect(lower(0)).rejects.toMatchObject({ data: expect.stringMatching(/at least 1/) })
    await expect(lower()).rejects.toMatchObject({ data: 'Lower target needs a target' })
    expect(row()?.target).toBe(3)
  })

  it('end Pauses the Habit, so it is Ended', async () => {
    const { ctx, viewer, row } = setup()

    await applyMissedHabitTargetDecision(ctx, viewer, { orgId: ORG, habitId: 'gym' as never, decision: 'end' })

    expect(row()?.phase).toBe('ended')
  })

  it("refuses an Ended Habit, a teammate's Habit, and a Habit from another org", async () => {
    const ended = setup({ phase: 'ended' })
    await expect(
      applyMissedHabitTargetDecision(ended.ctx, ended.viewer, { orgId: ORG, habitId: 'gym' as never, decision: 'end' }),
    ).rejects.toMatchObject({ data: 'This Habit is Ended or archived' })

    const { ctx, other, viewer } = setup()
    await expect(
      applyMissedHabitTargetDecision(ctx, other, { orgId: ORG, habitId: 'gym' as never, decision: 'end' }),
    ).rejects.toThrow('Access denied')
    await expect(
      applyMissedHabitTargetDecision(ctx, viewer, { orgId: OTHER_ORG, habitId: 'gym' as never, decision: 'end' }),
    ).rejects.toMatchObject({ data: 'Habit not found' })
  })
})

describe('apply_review_decision on a Missed Habit targets card by chat', () => {
  const chat = (args: object) => {
    const ctx = household([habit('gym', 'FREQ=WEEKLY;INTERVAL=1', 3)])
    const viewer = ctx._data.users[0]
    const runMutation = vi.fn(async (_ref: unknown, mutationArgs: Record<string, unknown>) => {
      const { userId: _userId, ...decisionArgs } = mutationArgs
      return applyMissedHabitTargetDecision(ctx, viewer, decisionArgs as never)
    })
    const result = executeTaskTool(
      { runQuery: vi.fn(), runMutation } as never,
      { userId: VIEWER, teamIds: ['team_a'] },
      'apply_review_decision',
      { orgId: ORG, timezone: TZ, ...args },
      { orgWideWrites: true },
    )
    return { result, runMutation, row: () => find(ctx._data.habits, { _id: 'gym' }) }
  }

  it('lowers the target with habitId and target, and needs no taskId', async () => {
    const { result, row } = chat({ kind: 'weeklyReview', decision: 'lowerTarget', habitId: 'gym', target: 2 })

    expect(await result).toMatchObject({ ok: true, data: { habitId: 'gym', decision: 'lowerTarget', target: 2 } })
    expect(row()?.target).toBe(2)
  })

  it('ends the Habit', async () => {
    const { result, row } = chat({ kind: 'weeklyReview', decision: 'end', habitId: 'gym' })

    expect(await result).toMatchObject({ ok: true })
    expect(row()?.phase).toBe('ended')
  })

  it('refuses as plain messages: outside the Weekly review, a Task decision, a missing or not lower target', async () => {
    const refused = async (args: object) => {
      const { result, runMutation } = chat(args)
      const outcome = await result
      return { outcome, wrote: runMutation.mock.calls.length > 0 }
    }

    expect(await refused({ kind: 'closeOut', decision: 'end', habitId: 'gym' })).toMatchObject({
      outcome: { ok: false, message: expect.stringMatching(/Weekly review only/) },
      wrote: false,
    })
    expect(await refused({ kind: 'weeklyReview', decision: 'archive', habitId: 'gym' })).toMatchObject({
      outcome: { ok: false, message: 'A Missed Habit targets card takes keep, lowerTarget, end' },
      wrote: false,
    })
    expect(await refused({ kind: 'weeklyReview', decision: 'lowerTarget', habitId: 'gym' })).toMatchObject({
      outcome: { ok: false, message: expect.stringMatching(/target .* is required/) },
      wrote: false,
    })
    expect(await refused({ kind: 'weeklyReview', decision: 'lowerTarget', habitId: 'gym', target: 4 })).toMatchObject({
      outcome: { ok: false, message: 'The new target must be lower than 3' },
    })
  })
})
