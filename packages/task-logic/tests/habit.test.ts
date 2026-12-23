import { describe, expect, it } from 'vitest'
import {
  addCheckToPeriod,
  lastFinishedPeriodCount,
  markDone,
  periodCount,
  undoCheck,
  type HabitCheck,
  type HabitCheckResult,
  type HabitPhase,
  type HabitSnapshot,
} from '../habit'

const TZ = 'Africa/Tunis'

const MON_2026_02_23_00_00 = 1_771_801_200_000
const MON_2026_02_23_08_00 = 1_771_830_000_000
const TUE_2026_03_03_00_00 = 1_772_492_400_000
const TUE_2026_03_03_10_00 = 1_772_528_400_000
const TUE_2026_03_03_18_00 = 1_772_557_200_000
const TUE_2026_03_03_21_00 = 1_772_568_000_000
const TUE_2026_03_03_23_30 = 1_772_577_000_000
const DAY_2026_03_03_START = 1_772_492_400_000
const DAY_2026_03_03_END = 1_772_578_799_999
const WED_2026_03_04_00_30 = 1_772_580_600_000
const DAY_2026_03_04_START = 1_772_578_800_000
const SUN_2026_03_01_END = 1_772_405_999_999
const WEEK_2026_03_02_START = 1_772_406_000_000
const WEEK_2026_03_02_END = 1_773_010_799_999
const DAY_2026_03_04_END = 1_772_665_199_999
const WEEK_2026_03_09_START = 1_773_010_800_000
const SUN_2026_03_08_20_00 = 1_772_996_400_000
const MON_2026_03_09_08_00 = 1_773_039_600_000
const BIWEEK_2026_03_09_END = 1_774_220_399_999
const FEB_15_2026_12_00 = 1_771_153_200_000
const MAR_15_2026_12_00 = 1_773_572_400_000
const APR_01_2026_09_00 = 1_775_030_400_000
const Q1_2026_START = 1_767_222_000_000
const Q1_2026_END = 1_774_997_999_999
const Q2_2026_START = 1_774_998_000_000
const Q2_2026_END = 1_782_860_399_999
const JUL_04_2026_15_00 = 1_783_173_600_000
const YEAR_2026_END = 1_798_757_999_999
const YEAR_2027_START = 1_798_758_000_000
const YEAR_2027_END = 1_830_293_999_999
const JAN_01_2027_01_00 = 1_798_761_600_000

const done = (id: string, at: number, counts = true): HabitCheck => ({
  id,
  at,
  counts,
  source: { kind: 'done' },
})

const weekly = (checks: HabitCheck[] = [], target = 2): HabitSnapshot => ({
  phase: 'active',
  period: { freq: 'weekly', interval: 1 },
  target,
  checks,
})

const snapshotOf = (result: HabitCheckResult): HabitSnapshot => {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.reason)
  return result.snapshot
}

const twoTuesdayChecks = (): HabitSnapshot => {
  const morning = snapshotOf(markDone(weekly(), TUE_2026_03_03_10_00, TZ, 'morning'))
  return snapshotOf(markDone(morning, TUE_2026_03_03_18_00, TZ, 'evening'))
}

const threeTuesdayChecks = (): HabitSnapshot =>
  snapshotOf(markDone(twoTuesdayChecks(), TUE_2026_03_03_21_00, TZ, 'night'))

describe('weekly interval 1', () => {
  it('counts two Tuesday checks in one ISO week, and Wednesday is that same week', () => {
    const start = weekly()
    const morning = markDone(start, TUE_2026_03_03_10_00, TZ, 'morning')
    const evening = markDone(snapshotOf(morning), TUE_2026_03_03_18_00, TZ, 'evening')
    const snapshot = snapshotOf(evening)

    expect(start.checks).toEqual([])
    expect(snapshot.checks).toEqual([done('morning', TUE_2026_03_03_10_00), done('evening', TUE_2026_03_03_18_00)])
    expect(periodCount(snapshot, TUE_2026_03_03_18_00, TZ)).toEqual({
      startMs: WEEK_2026_03_02_START,
      endMs: WEEK_2026_03_02_END,
      count: 2,
      target: 2,
    })
    expect(periodCount(snapshot, WED_2026_03_04_00_30, TZ)).toEqual({
      startMs: WEEK_2026_03_02_START,
      endMs: WEEK_2026_03_02_END,
      count: 2,
      target: 2,
    })
  })

  it('counts a third Tuesday check past the target', () => {
    const snapshot = threeTuesdayChecks()

    expect(periodCount(snapshot, TUE_2026_03_03_21_00, TZ)).toEqual({
      startMs: WEEK_2026_03_02_START,
      endMs: WEEK_2026_03_02_END,
      count: 3,
      target: 2,
    })
    expect(snapshot.checks).toEqual([
      done('morning', TUE_2026_03_03_10_00),
      done('evening', TUE_2026_03_03_18_00),
      done('night', TUE_2026_03_03_21_00),
    ])
  })

  it('undo without an id reverses only the latest Tuesday check and keeps it in the list', () => {
    const snapshot = threeTuesdayChecks()
    const undone = snapshotOf(undoCheck(snapshot, TUE_2026_03_03_21_00, TZ))

    expect(undone.checks).toEqual([
      done('morning', TUE_2026_03_03_10_00),
      done('evening', TUE_2026_03_03_18_00),
      done('night', TUE_2026_03_03_21_00, false),
    ])
    expect(periodCount(undone, TUE_2026_03_03_21_00, TZ).count).toBe(2)
    expect(snapshot.checks[2]?.counts).toBe(true)
  })

  it('undo without an id leaves the previous ISO week check counting', () => {
    const monday = snapshotOf(markDone(weekly(), MON_2026_02_23_08_00, TZ, 'monday'))
    const both = snapshotOf(markDone(monday, TUE_2026_03_03_10_00, TZ, 'tuesday'))
    const undone = snapshotOf(undoCheck(both, TUE_2026_03_03_10_00, TZ))

    expect(undone.checks).toEqual([done('monday', MON_2026_02_23_08_00), done('tuesday', TUE_2026_03_03_10_00, false)])
    expect(periodCount(undone, MON_2026_02_23_08_00, TZ)).toEqual({
      startMs: MON_2026_02_23_00_00,
      endMs: SUN_2026_03_01_END,
      count: 1,
      target: 2,
    })
    expect(periodCount(undone, TUE_2026_03_03_10_00, TZ).count).toBe(0)
  })

  it('undo with the Monday check id reverses that check while now is the next Tuesday', () => {
    const monday = snapshotOf(markDone(weekly(), MON_2026_02_23_08_00, TZ, 'monday'))
    const both = snapshotOf(markDone(monday, TUE_2026_03_03_10_00, TZ, 'tuesday'))
    const undone = snapshotOf(undoCheck(both, TUE_2026_03_03_10_00, TZ, 'monday'))

    expect(undone.checks).toEqual([done('monday', MON_2026_02_23_08_00, false), done('tuesday', TUE_2026_03_03_10_00)])
    expect(periodCount(undone, MON_2026_02_23_08_00, TZ).count).toBe(0)
    expect(periodCount(undone, TUE_2026_03_03_10_00, TZ).count).toBe(1)
  })
})

describe('closed phase', () => {
  const refuseNewChecks = (phase: HabitPhase, reason: 'phase_ended' | 'phase_archived') => {
    const snapshot: HabitSnapshot = {
      phase,
      period: { freq: 'weekly', interval: 1 },
      target: 2,
      checks: [done('kept', TUE_2026_03_03_10_00)],
    }

    expect(markDone(snapshot, TUE_2026_03_03_18_00, TZ, 'next')).toEqual({ ok: false, reason })
    expect(addCheckToPeriod(snapshot, WEEK_2026_03_02_START, TUE_2026_03_03_18_00, TZ, 'backfill')).toEqual({
      ok: false,
      reason,
    })
    expect(snapshot.checks).toEqual([done('kept', TUE_2026_03_03_10_00)])

    const undone = snapshotOf(undoCheck(snapshot, TUE_2026_03_03_18_00, TZ, 'kept'))
    expect(undone.phase).toBe(phase)
    expect(undone.checks).toEqual([done('kept', TUE_2026_03_03_10_00, false)])
  }

  it('ended refuses a new check and still reverses an existing one', () => {
    refuseNewChecks('ended', 'phase_ended')
  })

  it('archived refuses a new check and still reverses an existing one', () => {
    refuseNewChecks('archived', 'phase_archived')
  })
})

describe('addCheckToPeriod', () => {
  it('adds one check at Monday 00:00 of the current ISO week and counts it there', () => {
    const start = weekly([], 1)
    const added = snapshotOf(addCheckToPeriod(start, WEEK_2026_03_02_START, TUE_2026_03_03_18_00, TZ, 'week'))

    expect(added.checks).toEqual([done('week', WEEK_2026_03_02_START)])
    expect(periodCount(added, TUE_2026_03_03_18_00, TZ)).toEqual({
      startMs: WEEK_2026_03_02_START,
      endMs: WEEK_2026_03_02_END,
      count: 1,
      target: 1,
    })
  })

  it('refuses a future week and leaves the snapshot unchanged', () => {
    const start = weekly()
    expect(addCheckToPeriod(start, WEEK_2026_03_09_START, TUE_2026_03_03_18_00, TZ, 'future')).toEqual({
      ok: false,
      reason: 'future_period',
    })
    expect(start).toEqual(weekly())
  })

  it('refuses an instant that is not the start of a period', () => {
    const start = weekly()
    expect(addCheckToPeriod(start, TUE_2026_03_03_00_00, TUE_2026_03_03_18_00, TZ, 'tuesday')).toEqual({
      ok: false,
      reason: 'not_period_start',
    })
    expect(start).toEqual(weekly())
  })
})

describe('daily', () => {
  it('counts 23:30 Africa/Tunis on 2026-03-03 in that local day, not the next day', () => {
    const snapshot = snapshotOf(
      markDone(
        { phase: 'active', period: { freq: 'daily', interval: 1 }, target: 1, checks: [] },
        TUE_2026_03_03_23_30,
        TZ,
        'late',
      ),
    )

    expect(periodCount(snapshot, TUE_2026_03_03_23_30, TZ)).toEqual({
      startMs: DAY_2026_03_03_START,
      endMs: DAY_2026_03_03_END,
      count: 1,
      target: 1,
    })
    expect(periodCount(snapshot, WED_2026_03_04_00_30, TZ)).toEqual({
      startMs: DAY_2026_03_04_START,
      endMs: DAY_2026_03_04_END,
      count: 0,
      target: 1,
    })
  })
})

describe('monthly interval 3', () => {
  it('counts February and March in the first quarter and April in the next, with no met flag', () => {
    const quarter: HabitSnapshot = {
      phase: 'active',
      period: { freq: 'monthly', interval: 3 },
      target: 1,
      checks: [],
    }
    const february = snapshotOf(markDone(quarter, FEB_15_2026_12_00, TZ, 'feb'))
    const march = snapshotOf(markDone(february, MAR_15_2026_12_00, TZ, 'mar'))
    const april = snapshotOf(markDone(march, APR_01_2026_09_00, TZ, 'apr'))

    expect(periodCount(march, MAR_15_2026_12_00, TZ)).toEqual({
      startMs: Q1_2026_START,
      endMs: Q1_2026_END,
      count: 2,
      target: 1,
    })
    expect(periodCount(april, APR_01_2026_09_00, TZ)).toEqual({
      startMs: Q2_2026_START,
      endMs: Q2_2026_END,
      count: 1,
      target: 1,
    })
    expect(periodCount(april, MAR_15_2026_12_00, TZ).count).toBe(2)
    expect(april).toEqual({
      phase: 'active',
      period: { freq: 'monthly', interval: 3 },
      target: 1,
      checks: [done('feb', FEB_15_2026_12_00), done('mar', MAR_15_2026_12_00), done('apr', APR_01_2026_09_00)],
    })
  })
})

describe('weekly interval 2', () => {
  it('anchors on the Africa/Tunis ISO week containing 1970-01-01, so 2026-02-23 and 2026-03-08 share a window and 2026-03-09 starts the next', () => {
    const snapshot: HabitSnapshot = {
      phase: 'active',
      period: { freq: 'weekly', interval: 2 },
      target: 1,
      checks: [
        done('early', MON_2026_02_23_08_00),
        done('late', SUN_2026_03_08_20_00),
        done('next', MON_2026_03_09_08_00),
      ],
    }

    expect(periodCount(snapshot, MON_2026_02_23_08_00, TZ)).toEqual({
      startMs: MON_2026_02_23_00_00,
      endMs: WEEK_2026_03_02_END,
      count: 2,
      target: 1,
    })
    expect(periodCount(snapshot, SUN_2026_03_08_20_00, TZ)).toEqual({
      startMs: MON_2026_02_23_00_00,
      endMs: WEEK_2026_03_02_END,
      count: 2,
      target: 1,
    })
    expect(periodCount(snapshot, MON_2026_03_09_08_00, TZ)).toEqual({
      startMs: WEEK_2026_03_09_START,
      endMs: BIWEEK_2026_03_09_END,
      count: 1,
      target: 1,
    })
  })
})

describe('current rule assigns each check', () => {
  it('puts an existing Tuesday check in the local day after the rule changes from weekly to daily', () => {
    const tuesday = snapshotOf(markDone(weekly(), TUE_2026_03_03_10_00, TZ, 'morning'))
    const daily: HabitSnapshot = {
      phase: tuesday.phase,
      period: { freq: 'daily', interval: 1 },
      target: tuesday.target,
      checks: tuesday.checks,
    }

    expect(periodCount(daily, TUE_2026_03_03_10_00, TZ)).toEqual({
      startMs: DAY_2026_03_03_START,
      endMs: DAY_2026_03_03_END,
      count: 1,
      target: 2,
    })
  })

  it('counts a July check in the 2026 calendar year', () => {
    const year: HabitSnapshot = {
      phase: 'active',
      period: { freq: 'yearly', interval: 1 },
      target: 1,
      checks: [],
    }
    const snapshot = snapshotOf(markDone(year, JUL_04_2026_15_00, TZ, 'july'))

    expect(periodCount(snapshot, JUL_04_2026_15_00, TZ)).toEqual({
      startMs: Q1_2026_START,
      endMs: YEAR_2026_END,
      count: 1,
      target: 1,
    })
    expect(periodCount(snapshot, JAN_01_2027_01_00, TZ)).toEqual({
      startMs: YEAR_2027_START,
      endMs: YEAR_2027_END,
      count: 0,
      target: 1,
    })
  })
})

describe('check source', () => {
  it('counts a stored task-complete check the same way as a done check', () => {
    const snapshot = weekly([
      {
        id: 'from-task',
        at: TUE_2026_03_03_10_00,
        counts: true,
        source: { kind: 'taskComplete', taskId: 'task_1', completeId: 'complete_1' },
      },
    ])

    expect(periodCount(snapshot, TUE_2026_03_03_10_00, TZ)).toEqual({
      startMs: WEEK_2026_03_02_START,
      endMs: WEEK_2026_03_02_END,
      count: 1,
      target: 2,
    })
  })
})

describe('undo refusals', () => {
  it('refuses a missing id, an already reversed id, and an empty current period', () => {
    const snapshot = weekly([done('morning', TUE_2026_03_03_10_00, false)])

    expect(undoCheck(snapshot, TUE_2026_03_03_18_00, TZ, 'missing')).toEqual({
      ok: false,
      reason: 'missing_check',
    })
    expect(undoCheck(snapshot, TUE_2026_03_03_18_00, TZ, 'morning')).toEqual({
      ok: false,
      reason: 'already_reversed',
    })
    expect(undoCheck(snapshot, TUE_2026_03_03_18_00, TZ)).toEqual({
      ok: false,
      reason: 'no_counting_check',
    })
    expect(snapshot).toEqual(weekly([done('morning', TUE_2026_03_03_10_00, false)]))
  })
})

describe('lastFinishedPeriodCount', () => {
  it('counts the ISO week before the one holding now, at the current target', () => {
    const snapshot = weekly(
      [
        done('last_week', MON_2026_02_23_08_00),
        done('this_week', TUE_2026_03_03_10_00),
        done('reversed', MON_2026_02_23_08_00, false),
      ],
      3,
    )

    expect(lastFinishedPeriodCount(snapshot, TUE_2026_03_03_18_00, TZ)).toEqual({
      startMs: MON_2026_02_23_00_00,
      endMs: SUN_2026_03_01_END,
      count: 1,
      target: 3,
    })
  })
})
