import { DateTime } from 'luxon'
import { map } from 'lodash'
import { describe, expect, it } from 'vitest'
import {
  editReminderRow,
  newReminderDraft,
  planHabitReminderSection,
  planReminderSection,
  planReminderWrite,
  reminderDraftFromCadence,
  type HabitReminderSectionInput,
  type ReminderSectionInput,
  type SavedReminder,
} from '../reminder-chrome'

const TIMEZONE = 'Europe/Paris'
const DUE_AT_FIVE = DateTime.fromObject({ year: 2026, month: 10, day: 29, hour: 17 }, { zone: TIMEZONE }).toMillis()
const DUE_DAY_LEVEL = DateTime.fromObject({ year: 2026, month: 10, day: 29 }, { zone: TIMEZONE }).toMillis()

const plan = (overrides: Partial<ReminderSectionInput> = {}) =>
  planReminderSection({
    saved: [],
    local: [],
    isComplete: false,
    dueTimeMs: null,
    timezone: TIMEZONE,
    bannerDismissed: false,
    ...overrides,
  })

const everyDayAt = (id: string, hour: number, minute = 0): SavedReminder => ({
  _id: id,
  hour,
  minute,
  days: { kind: 'every_day' },
})

describe('Notify', () => {
  it('adds one every-day Reminder at a time-specific Due clock', () => {
    expect(plan({ dueTimeMs: DUE_AT_FIVE }).notify).toEqual({
      kind: 'add',
      cadence: { hour: 17, minute: 0, days: { kind: 'every_day' } },
    })
  })

  it('does nothing when that every-day Reminder is already there', () => {
    expect(plan({ dueTimeMs: DUE_AT_FIVE, saved: [everyDayAt('r1', 17)] }).notify).toEqual({ kind: 'noop' })
  })

  it('still adds when the Due clock exists only on chosen weekdays', () => {
    const weekdaysOnly: SavedReminder = { _id: 'r1', hour: 17, minute: 0, days: { kind: 'weekdays', days: [1] } }
    expect(plan({ dueTimeMs: DUE_AT_FIVE, saved: [weekdaysOnly] }).notify.kind).toBe('add')
  })

  it('opens a blank row for a day-level Due or no Due', () => {
    expect(plan({ dueTimeMs: DUE_DAY_LEVEL }).notify).toEqual({ kind: 'blank' })
    expect(plan({ dueTimeMs: null }).notify).toEqual({ kind: 'blank' })
  })

  it('does not open a second blank row while one is still waiting for a time', () => {
    expect(plan({ local: [newReminderDraft('d1')] }).notify).toEqual({ kind: 'noop' })
  })
})

describe('rows', () => {
  it('shows a saved Reminder with its clock, days, and chips', () => {
    const saved: SavedReminder = { _id: 'r1', hour: 8, minute: 5, days: { kind: 'weekdays', days: [3, 1] } }
    const [row] = plan({ saved: [saved] }).rows
    expect(row).toMatchObject({
      key: 'r1',
      reminderId: 'r1',
      timeValue: '08:05',
      everyDay: false,
      weekdays: [1, 3],
      canFire: true,
      label: 'Mon, Wed at 08:05',
    })
    expect(map(row.chips, 'selected')).toEqual([true, false, true, false, false, false, false])
  })

  it('says a row with Every day off and no weekday cannot fire, and holds it from the server', () => {
    const saved: SavedReminder = { _id: 'r1', hour: 9, minute: 0, days: { kind: 'weekdays', days: [2] } }
    const [row] = plan({ saved: [saved] }).rows
    const edited = editReminderRow(row, { kind: 'weekday', weekday: 2 })
    expect(edited.write).toEqual({ kind: 'hold' })
    const [shown] = plan({ saved: [saved], local: [edited.row] }).rows
    expect(shown).toMatchObject({ canFire: false, warning: true, label: 'Cannot fire. Pick a day.' })
  })

  it('saves a held row once a day is picked again', () => {
    const held = { ...newReminderDraft('r1'), reminderId: 'r1', time: { hour: 9, minute: 0 }, everyDay: false }
    expect(editReminderRow(held, { kind: 'weekday', weekday: 5 }).write).toEqual({
      kind: 'update',
      reminderId: 'r1',
      cadence: { hour: 9, minute: 0, days: { kind: 'weekdays', days: [5] } },
    })
  })

  it('turning Every day off keeps every weekday lit so the Reminder keeps firing', () => {
    const [row] = plan({ saved: [everyDayAt('r1', 9)] }).rows
    const { write } = editReminderRow(row, { kind: 'everyDay', on: false })
    expect(write).toEqual({
      kind: 'update',
      reminderId: 'r1',
      cadence: { hour: 9, minute: 0, days: { kind: 'weekdays', days: [1, 2, 3, 4, 5, 6, 7] } },
    })
  })

  it('unlighting one day of an every-day row keeps the other six', () => {
    const [row] = plan({ saved: [everyDayAt('r1', 9)] }).rows
    const { row: next } = editReminderRow(row, { kind: 'weekday', weekday: 7 })
    expect(next).toMatchObject({ everyDay: false, weekdays: [1, 2, 3, 4, 5, 6] })
  })

  it('creates a blank draft only once it has a time', () => {
    const draft = newReminderDraft('d1')
    expect(plan({ local: [draft] }).rows[0]).toMatchObject({ canFire: false, warning: false, label: 'Pick a time.' })
    expect(editReminderRow(draft, { kind: 'time', value: '07:30' }).write).toEqual({
      kind: 'create',
      cadence: { hour: 7, minute: 30, days: { kind: 'every_day' } },
    })
  })

  it('ignores a cleared time input', () => {
    const [row] = plan({ saved: [everyDayAt('r1', 9)] }).rows
    expect(editReminderRow(row, { kind: 'time', value: '' }).row.time).toEqual({ hour: 9, minute: 0 })
  })
})

describe('Notify add', () => {
  it('creates the Reminder Notify planned', () => {
    const notify = plan({ dueTimeMs: DUE_AT_FIVE }).notify
    if (notify.kind !== 'add') throw new Error('expected Notify to add')
    expect(planReminderWrite(reminderDraftFromCadence('d1', notify.cadence))).toEqual({
      kind: 'create',
      cadence: { hour: 17, minute: 0, days: { kind: 'every_day' } },
    })
  })
})

describe('status sentence', () => {
  it('fires until complete, and goes quiet while complete', () => {
    expect(plan({ saved: [everyDayAt('r1', 9)] }).statusSentence).toBe('Fires until this task is complete.')
    expect(plan({ saved: [everyDayAt('r1', 9)], isComplete: true }).statusSentence).toBe(
      'Quiet while this task is complete.',
    )
  })

  it('is absent with no Reminders', () => {
    expect(plan().statusSentence).toBeNull()
  })
})

describe('Habit status sentence', () => {
  const habitPlan = (overrides: Partial<HabitReminderSectionInput> = {}) =>
    planHabitReminderSection({
      saved: [everyDayAt('r1', 8)],
      local: [],
      phase: 'active',
      count: 0,
      target: 2,
      period: 'this week',
      ...overrides,
    })

  it('fires until the target this period, then reads quiet once met', () => {
    expect(habitPlan({ count: 1 }).statusSentence).toBe('Fires until 2 this week. 1/2 so far.')
    expect(habitPlan({ count: 2 }).statusSentence).toBe(
      'Quiet for the rest of this week. 2/2 met. Fires again if a check is undone.',
    )
  })

  it('reads quiet while Ended or archived, and is absent with no Reminders', () => {
    expect(habitPlan({ phase: 'ended' }).statusSentence).toBe(
      'Quiet while this habit is ended. Resume keeps these reminders.',
    )
    expect(habitPlan({ phase: 'archived' }).statusSentence).toBe(
      'Quiet while this habit is archived. Restore keeps these reminders.',
    )
    expect(habitPlan({ saved: [] }).statusSentence).toBeNull()
  })

  it('shares the Task row model', () => {
    expect(map(habitPlan().rows, 'label')).toEqual(['Every day at 08:00'])
  })
})

describe('cutover banner', () => {
  it('shows only for a time-specific Due with no saved Reminders, until dismissed', () => {
    expect(plan({ dueTimeMs: DUE_AT_FIVE }).showCutoverBanner).toBe(true)
    expect(plan({ dueTimeMs: DUE_AT_FIVE, saved: [everyDayAt('r1', 9)] }).showCutoverBanner).toBe(false)
    expect(plan({ dueTimeMs: DUE_DAY_LEVEL }).showCutoverBanner).toBe(false)
    expect(plan({ dueTimeMs: null }).showCutoverBanner).toBe(false)
    expect(plan({ dueTimeMs: DUE_AT_FIVE, bannerDismissed: true }).showCutoverBanner).toBe(false)
  })
})
