import { describe, expect, it } from 'vitest'
import { filter, find, map, omit } from 'lodash'
import { createMultiTableMockCtx } from './tasks.interactions.fixture.test'
import {
  addHabitCheckToPeriod,
  createHabit,
  editHabit,
  listHabitHistory,
  listHabitLedger,
  markHabitDone,
  transitionHabit,
  undoHabitCheck,
} from './lib/habitLedger'

const TZ = 'Africa/Tunis'
const ORG = 'org_1' as any
const OTHER_ORG = 'org_2' as any

const localTime = (month: number, day: number, hour: number, minute = 0) =>
  Date.UTC(2026, month - 1, day, hour - 1, minute)

const MON_FEB_23_START = localTime(2, 23, 0)
const WED_FEB_25_09_00 = localTime(2, 25, 9)
const MON_MAR_02_START = localTime(3, 2, 0)
const SUN_MAR_08_END = localTime(3, 9, 0) - 1
const TUE_MAR_03_00_00 = localTime(3, 3, 0)
const TUE_MAR_03_10_00 = localTime(3, 3, 10)
const TUE_MAR_03_18_00 = localTime(3, 3, 18)
const TUE_MAR_03_21_00 = localTime(3, 3, 21)
const TUE_MAR_03_END = localTime(3, 4, 0) - 1
const WED_MAR_04_08_00 = localTime(3, 4, 8)
const MON_MAR_09_START = localTime(3, 9, 0)

const gym = { title: 'Gym', rrule: 'FREQ=WEEKLY', target: 2, timezone: TZ }

const household = () => {
  const ctx = createMultiTableMockCtx({
    users: [
      { _id: 'user_1', clerkId: 'clerk_user_1' },
      { _id: 'user_2', clerkId: 'clerk_user_2' },
    ],
    teams: [{ _id: 'team_a', memberIds: ['user_1', 'user_2'], ownerIds: [], orgId: ORG }],
    teamMemberLinks: [],
    habits: [],
    habitChecks: [],
  }) as any
  const owner = ctx._data.users[0]
  const housemate = ctx._data.users[1]
  const ledgerAt = async (nowMs: number, user = owner) => listHabitLedger(ctx, user, ORG, nowMs)
  const rowAt = async (habitId: string, nowMs: number) => find(await ledgerAt(nowMs), (row) => row._id === habitId)
  const checksOf = (habitId: string) =>
    map(filter(ctx._data.habitChecks, { habitId }), (row) => omit(row, '_creationTime'))
  return { ctx, owner, housemate, ledgerAt, rowAt, checksOf }
}

describe('Gym is 2 per week and they tap Done twice on Tuesday', () => {
  it('counts two Habit checks in this ISO week, and Wednesday is the same period', async () => {
    const { ctx, owner, rowAt } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })

    await markHabitDone(ctx, owner, habitId, TUE_MAR_03_10_00)
    await markHabitDone(ctx, owner, habitId, TUE_MAR_03_18_00)

    const expected = {
      _id: habitId,
      title: 'Gym',
      rrule: 'FREQ=WEEKLY;INTERVAL=1',
      timezone: TZ,
      phase: 'active',
      target: 2,
      count: 2,
      periodStartMs: MON_MAR_02_START,
      periodEndMs: SUN_MAR_08_END,
      recentPeriods: expect.any(Array),
    }
    expect(await rowAt(habitId, TUE_MAR_03_18_00)).toEqual(expected)
    expect(await rowAt(habitId, WED_MAR_04_08_00)).toEqual(expected)
    expect((await rowAt(habitId, MON_MAR_09_START))?.count).toBe(0)
  })

  it('a third Done past the target still counts', async () => {
    const { ctx, owner, rowAt, checksOf } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })

    await markHabitDone(ctx, owner, habitId, TUE_MAR_03_10_00)
    await markHabitDone(ctx, owner, habitId, TUE_MAR_03_18_00)
    await markHabitDone(ctx, owner, habitId, TUE_MAR_03_21_00)

    expect(await rowAt(habitId, TUE_MAR_03_21_00)).toMatchObject({ count: 3, target: 2 })
    expect(map(checksOf(habitId), 'source')).toEqual([{ kind: 'done' }, { kind: 'done' }, { kind: 'done' }])
  })
})

describe('The ledger row carries the last six periods for the bars', () => {
  it('counts last week’s check in its own period and leaves an undone check out', async () => {
    const { ctx, owner, rowAt } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })
    await markHabitDone(ctx, owner, habitId, WED_FEB_25_09_00)
    await markHabitDone(ctx, owner, habitId, TUE_MAR_03_10_00)
    await markHabitDone(ctx, owner, habitId, TUE_MAR_03_18_00)
    await undoHabitCheck(ctx, owner, { habitId }, TUE_MAR_03_21_00)

    const recent = (await rowAt(habitId, TUE_MAR_03_21_00))?.recentPeriods
    expect(map(recent, 'count')).toEqual([1, 1, 0, 0, 0, 0])
    expect(map(recent, 'startMs').slice(0, 2)).toEqual([MON_MAR_02_START, MON_FEB_23_START])
  })
})

describe('Undo on a Habit', () => {
  it('drops the count and keeps the latest check in the history as reversed', async () => {
    const { ctx, owner, rowAt, checksOf } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })
    const morning = await markHabitDone(ctx, owner, habitId, TUE_MAR_03_10_00)
    const evening = await markHabitDone(ctx, owner, habitId, TUE_MAR_03_18_00)

    const reversed = await undoHabitCheck(ctx, owner, { habitId }, TUE_MAR_03_21_00)

    expect(reversed).toBe(evening)
    expect(await rowAt(habitId, TUE_MAR_03_21_00)).toMatchObject({ count: 1, target: 2 })
    expect(checksOf(habitId)).toEqual([
      { _id: morning, habitId, at: TUE_MAR_03_10_00, source: { kind: 'done' } },
      { _id: evening, habitId, at: TUE_MAR_03_18_00, source: { kind: 'done' }, reversedAt: TUE_MAR_03_21_00 },
    ])
  })

  it('a bare Undo does not reach into last week; naming last week’s check reverses it', async () => {
    const { ctx, owner, rowAt } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })
    const lastWeek = await markHabitDone(ctx, owner, habitId, WED_FEB_25_09_00)

    await expect(undoHabitCheck(ctx, owner, { habitId }, TUE_MAR_03_10_00)).rejects.toMatchObject({
      data: 'no_counting_check',
    })
    expect((await rowAt(habitId, WED_FEB_25_09_00))?.count).toBe(1)

    expect(await undoHabitCheck(ctx, owner, { habitId, checkId: lastWeek }, TUE_MAR_03_10_00)).toBe(lastWeek)
    expect((await rowAt(habitId, WED_FEB_25_09_00))?.count).toBe(0)
    await expect(undoHabitCheck(ctx, owner, { habitId, checkId: lastWeek }, TUE_MAR_03_10_00)).rejects.toMatchObject({
      data: 'already_reversed',
    })
  })

  it('refuses a check that belongs to another Habit', async () => {
    const { ctx, owner } = household()
    const gymId = await createHabit(ctx, owner, { orgId: ORG, ...gym })
    const readId = await createHabit(ctx, owner, { orgId: ORG, ...gym, title: 'Read' })
    const readCheck = await markHabitDone(ctx, owner, readId, TUE_MAR_03_10_00)

    await expect(
      undoHabitCheck(ctx, owner, { habitId: gymId, checkId: readCheck }, TUE_MAR_03_18_00),
    ).rejects.toMatchObject({ data: 'missing_check' })
  })
})

describe('The overflow action adds one check to a current or past period', () => {
  it('times the check at the period start and counts it in that period', async () => {
    const { ctx, owner, rowAt, checksOf } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })

    await addHabitCheckToPeriod(ctx, owner, { habitId, periodStartMs: MON_FEB_23_START }, TUE_MAR_03_10_00)
    await addHabitCheckToPeriod(ctx, owner, { habitId, periodStartMs: MON_MAR_02_START }, TUE_MAR_03_10_00)

    expect(map(checksOf(habitId), (check) => [check.at, check.source])).toEqual([
      [MON_FEB_23_START, { kind: 'addToPeriod' }],
      [MON_MAR_02_START, { kind: 'addToPeriod' }],
    ])
    expect((await rowAt(habitId, WED_FEB_25_09_00))?.count).toBe(1)
    expect((await rowAt(habitId, TUE_MAR_03_10_00))?.count).toBe(1)
  })

  it('refuses a future period and an instant that is not a period start', async () => {
    const { ctx, owner, checksOf } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })

    await expect(
      addHabitCheckToPeriod(ctx, owner, { habitId, periodStartMs: MON_MAR_09_START }, TUE_MAR_03_10_00),
    ).rejects.toMatchObject({ data: 'future_period' })
    await expect(
      addHabitCheckToPeriod(ctx, owner, { habitId, periodStartMs: TUE_MAR_03_00_00 }, TUE_MAR_03_10_00),
    ).rejects.toMatchObject({ data: 'not_period_start' })
    expect(checksOf(habitId)).toEqual([])
  })
})

describe('User hits End on a Habit', () => {
  it('an Ended Habit refuses Done and period-add, still reverses, and Resume takes checks again', async () => {
    const { ctx, owner, rowAt, checksOf } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })
    const kept = await markHabitDone(ctx, owner, habitId, TUE_MAR_03_10_00)

    await transitionHabit(ctx, owner, habitId, 'end')

    expect(await rowAt(habitId, TUE_MAR_03_18_00)).toMatchObject({ phase: 'ended', count: 1 })
    await expect(markHabitDone(ctx, owner, habitId, TUE_MAR_03_18_00)).rejects.toMatchObject({ data: 'phase_ended' })
    await expect(
      addHabitCheckToPeriod(ctx, owner, { habitId, periodStartMs: MON_MAR_02_START }, TUE_MAR_03_18_00),
    ).rejects.toMatchObject({ data: 'phase_ended' })
    expect(await undoHabitCheck(ctx, owner, { habitId }, TUE_MAR_03_18_00)).toBe(kept)

    await transitionHabit(ctx, owner, habitId, 'resume')
    await markHabitDone(ctx, owner, habitId, TUE_MAR_03_21_00)
    expect(await rowAt(habitId, TUE_MAR_03_21_00)).toMatchObject({ phase: 'active', count: 1 })
    expect(checksOf(habitId)).toHaveLength(2)
  })

  it('Archive hides it from checks; Restore brings the same Habit back', async () => {
    const { ctx, owner, rowAt } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })
    await markHabitDone(ctx, owner, habitId, TUE_MAR_03_10_00)
    await transitionHabit(ctx, owner, habitId, 'end')

    await transitionHabit(ctx, owner, habitId, 'archive')
    await expect(markHabitDone(ctx, owner, habitId, TUE_MAR_03_18_00)).rejects.toMatchObject({
      data: 'phase_archived',
    })
    await expect(transitionHabit(ctx, owner, habitId, 'resume')).rejects.toMatchObject({
      data: 'habit_phase_transition_refused',
    })

    await transitionHabit(ctx, owner, habitId, 'restore')
    await markHabitDone(ctx, owner, habitId, TUE_MAR_03_18_00)
    expect(await rowAt(habitId, TUE_MAR_03_18_00)).toMatchObject({ phase: 'active', count: 2 })
  })

  it('repeating End leaves it Ended', async () => {
    const { ctx, owner, rowAt } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })

    await transitionHabit(ctx, owner, habitId, 'end')
    await transitionHabit(ctx, owner, habitId, 'end')

    expect((await rowAt(habitId, TUE_MAR_03_10_00))?.phase).toBe('ended')
  })
})

describe('Only the owner sees and writes their Habit', () => {
  it('a housemate in the same org sees no row and cannot check, undo, edit, or End it', async () => {
    const { ctx, owner, housemate, ledgerAt, checksOf } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })
    const check = await markHabitDone(ctx, owner, habitId, TUE_MAR_03_10_00)

    expect(await ledgerAt(TUE_MAR_03_18_00, housemate)).toEqual([])
    await expect(markHabitDone(ctx, housemate, habitId, TUE_MAR_03_18_00)).rejects.toThrow('Access denied')
    await expect(
      addHabitCheckToPeriod(ctx, housemate, { habitId, periodStartMs: MON_MAR_02_START }, TUE_MAR_03_18_00),
    ).rejects.toThrow('Access denied')
    await expect(undoHabitCheck(ctx, housemate, { habitId, checkId: check }, TUE_MAR_03_18_00)).rejects.toThrow(
      'Access denied',
    )
    await expect(editHabit(ctx, housemate, { habitId, target: 5 })).rejects.toThrow('Access denied')
    await expect(transitionHabit(ctx, housemate, habitId, 'end')).rejects.toThrow('Access denied')
    expect(checksOf(habitId)).toEqual([{ _id: check, habitId, at: TUE_MAR_03_10_00, source: { kind: 'done' } }])
  })

  it('refuses a create in an org the user does not belong to, and lists nothing there', async () => {
    const { ctx, owner } = household()

    await expect(createHabit(ctx, owner, { orgId: OTHER_ORG, ...gym })).rejects.toThrow('Access denied')
    expect(await listHabitLedger(ctx, owner, OTHER_ORG, TUE_MAR_03_10_00)).toEqual([])
  })
})

describe('The RRULE selects the calendar period', () => {
  it('refuses BYDAY, sub-daily, and capped rules, and a target below one', async () => {
    const { ctx, owner, ledgerAt } = household()

    for (const rrule of ['FREQ=WEEKLY;BYDAY=MO,WE', 'FREQ=HOURLY', 'FREQ=DAILY;COUNT=10', 'not a rule']) {
      await expect(createHabit(ctx, owner, { orgId: ORG, ...gym, rrule })).rejects.toMatchObject({
        data: 'habit_rrule_not_a_period',
      })
    }
    await expect(createHabit(ctx, owner, { orgId: ORG, ...gym, target: 0 })).rejects.toMatchObject({
      data: 'habit_target_not_positive',
    })
    expect(await ledgerAt(TUE_MAR_03_10_00)).toEqual([])
  })

  it('after an edit to daily, Tuesday’s check sits in Tuesday and the new target applies', async () => {
    const { ctx, owner, rowAt } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })
    await markHabitDone(ctx, owner, habitId, TUE_MAR_03_10_00)

    await editHabit(ctx, owner, { habitId, title: 'Morning gym', rrule: 'RRULE:FREQ=DAILY', target: 1 })

    expect(await rowAt(habitId, TUE_MAR_03_18_00)).toMatchObject({
      title: 'Morning gym',
      rrule: 'FREQ=DAILY;INTERVAL=1',
      target: 1,
      count: 1,
      periodStartMs: TUE_MAR_03_00_00,
      periodEndMs: TUE_MAR_03_END,
    })
    expect((await rowAt(habitId, WED_MAR_04_08_00))?.count).toBe(0)
  })
})

describe('History opens under the Habit name', () => {
  it('lists this week and earlier weeks newest first, keeping a reversed check with its reversedAt', async () => {
    const { ctx, owner } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })
    const lastWeek = await markHabitDone(ctx, owner, habitId, WED_FEB_25_09_00)
    const morning = await markHabitDone(ctx, owner, habitId, TUE_MAR_03_10_00)
    const evening = await markHabitDone(ctx, owner, habitId, TUE_MAR_03_18_00)
    await undoHabitCheck(ctx, owner, { habitId }, TUE_MAR_03_21_00)

    const periods = await listHabitHistory(ctx, owner, habitId, WED_MAR_04_08_00)

    expect(periods).toHaveLength(6)
    expect(periods[0]).toEqual({
      startMs: MON_MAR_02_START,
      endMs: SUN_MAR_08_END,
      count: 1,
      checks: [
        { _id: evening, at: TUE_MAR_03_18_00, source: { kind: 'done' }, reversedAt: TUE_MAR_03_21_00 },
        { _id: morning, at: TUE_MAR_03_10_00, source: { kind: 'done' } },
      ],
    })
    expect(periods[1]).toEqual({
      startMs: MON_FEB_23_START,
      endMs: MON_MAR_02_START - 1,
      count: 1,
      checks: [{ _id: lastWeek, at: WED_FEB_25_09_00, source: { kind: 'done' } }],
    })
    expect(map(periods.slice(2), 'checks')).toEqual([[], [], [], []])
  })

  it('an Archived Habit still shows its history to the owner, and a housemate is refused', async () => {
    const { ctx, owner, housemate } = household()
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })
    await addHabitCheckToPeriod(ctx, owner, { habitId, periodStartMs: MON_MAR_02_START }, TUE_MAR_03_10_00)
    await transitionHabit(ctx, owner, habitId, 'archive')

    const [current] = await listHabitHistory(ctx, owner, habitId, TUE_MAR_03_18_00)

    expect(current).toMatchObject({ count: 1, checks: [{ at: MON_MAR_02_START, source: { kind: 'addToPeriod' } }] })
    await expect(listHabitHistory(ctx, housemate, habitId, TUE_MAR_03_18_00)).rejects.toThrow('Access denied')
  })
})

describe('The timezone picks the period boundaries', () => {
  it('refuses a zone that is not IANA on create and on edit', async () => {
    const { ctx, owner, rowAt } = household()

    await expect(createHabit(ctx, owner, { orgId: ORG, ...gym, timezone: 'Nope' })).rejects.toMatchObject({
      data: 'habit_timezone_invalid',
    })
    const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })
    await expect(editHabit(ctx, owner, { habitId, timezone: 'Nope' })).rejects.toMatchObject({
      data: 'habit_timezone_invalid',
    })
    expect(await rowAt(habitId, TUE_MAR_03_10_00)).toMatchObject({ timezone: TZ, periodStartMs: MON_MAR_02_START })
  })
})
