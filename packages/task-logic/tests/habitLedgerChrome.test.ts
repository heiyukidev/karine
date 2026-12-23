import { last, map } from 'lodash'
import { describe, expect, it } from 'vitest'
import {
  habitCheckCaption,
  habitLedgerErrorMessage,
  habitLedgerLine,
  habitLedgerNextRolloverMs,
  habitLedgerVerbs,
  habitPeriodChoices,
  habitPeriodTitle,
  HABIT_LEDGER_VERB_LABELS,
  orderHabitLedgerRows,
} from '../habits-chrome'

const TZ = 'Africa/Tunis'
const WEEKLY = 'FREQ=WEEKLY;INTERVAL=1'
const localTime = (month: number, day: number, hour: number, minute = 0) =>
  Date.UTC(2026, month - 1, day, hour - 1, minute)
const MON_MAR_02_START = localTime(3, 2, 0)
const MON_FEB_23_START = localTime(2, 23, 0)

const gymRow = (count: number) => ({
  rrule: WEEKLY,
  timezone: TZ,
  count,
  target: 2,
  periodStartMs: MON_MAR_02_START,
})

describe('The ledger row reads as the count for the current period', () => {
  it('shows 2/2 this week, then 1/2 after an undo', () => {
    expect(habitLedgerLine(gymRow(2))).toBe('2/2 this week')
    expect(habitLedgerLine(gymRow(1))).toBe('1/2 this week')
  })

  it('names each period by its rule', () => {
    expect(habitLedgerLine({ ...gymRow(1), rrule: 'FREQ=DAILY;INTERVAL=1', target: 1 })).toBe('1/1 today')
    expect(habitLedgerLine({ ...gymRow(0), rrule: 'FREQ=MONTHLY;INTERVAL=1' })).toBe('0/2 this month')
    expect(habitLedgerLine({ ...gymRow(0), rrule: 'FREQ=WEEKLY;INTERVAL=2' })).toBe('0/2 this period')
  })
})

describe('History titles each period and each check', () => {
  it('titles the current week and an earlier week', () => {
    const base = { rrule: WEEKLY, timezone: TZ, currentStartMs: MON_MAR_02_START }
    expect(habitPeriodTitle({ ...base, startMs: MON_MAR_02_START })).toBe('This week')
    expect(habitPeriodTitle({ ...base, startMs: MON_FEB_23_START })).toBe('Week of 23 Feb')
  })

  it('captions a check with its local time, its source, and whether it was undone', () => {
    const at = localTime(3, 3, 10)
    expect(habitCheckCaption({ at, source: { kind: 'done' } }, TZ)).toBe('Tue 3 Mar · 10:00 · Done')
    expect(habitCheckCaption({ at, source: { kind: 'addToPeriod' } }, TZ)).toBe('Tue 3 Mar · 10:00 · Added to period')
    expect(habitCheckCaption({ at, source: { kind: 'done' }, reversedAt: at + 1 }, TZ)).toBe(
      'Tue 3 Mar · 10:00 · Undone',
    )
  })
})

describe('Lifecycle actions follow the phase', () => {
  it('offers End and Archive when active, Resume and Archive when ended, Restore when archived', () => {
    const labels = (phase: 'active' | 'ended' | 'archived') =>
      habitLedgerVerbs(phase).map((verb) => HABIT_LEDGER_VERB_LABELS[verb])
    expect(labels('active')).toEqual(['End', 'Archive'])
    expect(labels('ended')).toEqual(['Resume', 'Archive'])
    expect(labels('archived')).toEqual(['Restore'])
  })
})

describe('A subscribed ledger re-queries when the earliest period ends', () => {
  it('returns the instant after the earliest period end, or nothing for an empty ledger', () => {
    expect(habitLedgerNextRolloverMs([{ periodEndMs: 500 }, { periodEndMs: 200 }])).toBe(201)
    expect(habitLedgerNextRolloverMs([])).toBeUndefined()
  })
})

describe('Live Habits list above history', () => {
  it('puts active Habits first, then Ended, then Archived, keeping the ledger order within each', () => {
    const rows = [
      { title: 'Old run', phase: 'archived' as const },
      { title: 'Read', phase: 'ended' as const },
      { title: 'Gym', phase: 'active' as const },
      { title: 'Old swim', phase: 'archived' as const },
      { title: 'Walk', phase: 'active' as const },
    ]
    expect(orderHabitLedgerRows(rows).map((row) => row.title)).toEqual(['Gym', 'Walk', 'Read', 'Old run', 'Old swim'])
  })
})

describe('Refusals read as copy', () => {
  it('maps a ConvexError code and falls back for anything else', () => {
    expect(habitLedgerErrorMessage({ data: 'no_counting_check' })).toBe('Nothing to undo in this period.')
    expect(habitLedgerErrorMessage({ data: 'something_new' })).toBe('Unable to update this habit')
    expect(habitLedgerErrorMessage(new Error('Access denied'))).toBe('Unable to update this habit')
  })
})

describe("A Habit's edit offers the plain periods, and its own when it spans several", () => {
  it('offers Day, Week, Month and Year for a weekly Habit', () => {
    expect(map(habitPeriodChoices(WEEKLY), 'label')).toEqual(['Day', 'Week', 'Month', 'Year'])
  })

  it('adds "2 weeks" for a Habit counted every 2 weeks', () => {
    expect(last(habitPeriodChoices('FREQ=WEEKLY;INTERVAL=2'))).toEqual({
      rrule: 'FREQ=WEEKLY;INTERVAL=2',
      label: '2 weeks',
    })
  })
})
