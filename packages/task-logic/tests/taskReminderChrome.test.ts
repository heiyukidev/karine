import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import {
  editTaskReminderRow,
  newTaskReminderDraft,
  planTaskReminderSection,
  planTaskReminderWrite,
  type SavedTaskReminder,
  type TaskReminderSectionInput,
} from '../reminder-chrome'

const TIMEZONE = 'Europe/Paris'
const at = (day: number, hour: number, minute = 0) =>
  DateTime.fromObject({ year: 2026, month: 11, day, hour, minute }, { zone: TIMEZONE }).toMillis()
const NOW = at(3, 12)

const saved = (overrides: Partial<SavedTaskReminder> = {}): SavedTaskReminder => ({
  _id: 'r1',
  hour: 18,
  minute: 30,
  days: { kind: 'every_day' },
  at: at(4, 18, 30),
  untilDone: false,
  ...overrides,
})

const plan = (overrides: Partial<TaskReminderSectionInput> = {}) =>
  planTaskReminderSection({
    saved: [],
    local: [],
    isComplete: false,
    dueTimeMs: null,
    timezone: TIMEZONE,
    nowMs: NOW,
    bannerDismissed: true,
    ...overrides,
  })

describe('Task Reminder rows', () => {
  it('shows a saved one-shot with its date and time, armed while ahead', () => {
    const [row] = plan({ saved: [saved()] }).rows
    expect(row).toMatchObject({ dateValue: '2026-11-04', timeValue: '18:30', untilDone: false, rung: false })
  })

  it('a one-shot past its time is Rung, even on a reopened Complete Task', () => {
    const [row] = plan({ saved: [saved({ at: at(2, 9) })], isComplete: false }).rows
    expect(row.rung).toBe(true)
  })

  it('an Until done Reminder on a Complete Task is muted, not Rung', () => {
    const result = plan({ saved: [saved({ at: at(2, 9), untilDone: true })], isComplete: true })
    expect(result.rows[0]).toMatchObject({ rung: false, muted: true })
    expect(result.statusSentence).toBe('Until done Reminders are paused while this task is complete.')
  })

  it('a blank draft holds on today until it gets a time, then writes a one-shot', () => {
    const draft = newTaskReminderDraft('k', NOW, TIMEZONE)
    expect(draft.date).toBe('2026-11-03')
    expect(planTaskReminderWrite(draft, TIMEZONE)).toEqual({ kind: 'hold' })
    const timed = editTaskReminderRow(draft, { kind: 'time', value: '17:00' })
    expect(planTaskReminderWrite(timed, TIMEZONE)).toEqual({
      kind: 'create',
      schedule: { at: at(3, 17), untilDone: false, days: { kind: 'every_day' } },
    })
  })

  it('switching Until done on starts from every day; clearing every day holds with a hint', () => {
    const draft = editTaskReminderRow(newTaskReminderDraft('k', NOW, TIMEZONE), { kind: 'time', value: '08:00' })
    const untilDone = editTaskReminderRow(draft, { kind: 'untilDone', on: true })
    expect(planTaskReminderWrite(untilDone, TIMEZONE)).toMatchObject({
      schedule: { untilDone: true, days: { kind: 'every_day' } },
    })
    let none = untilDone
    for (const weekday of [1, 2, 3, 4, 5, 6, 7]) none = editTaskReminderRow(none, { kind: 'weekday', weekday })
    expect(planTaskReminderWrite(none, TIMEZONE)).toEqual({ kind: 'hold' })
    expect(plan({ local: [none] }).rows[0].hint).toBe('Pick a day to repeat on.')
  })

  it('Notify prefills a one-shot at a future time-specific start, once', () => {
    expect(plan({ dueTimeMs: at(5, 10) }).notify).toEqual({ kind: 'add', at: at(5, 10) })
    expect(plan({ dueTimeMs: at(5, 10), saved: [saved({ at: at(5, 10) })] }).notify).toEqual({ kind: 'noop' })
  })

  it('Notify opens blank for a past, day-level or missing start', () => {
    expect(plan({ dueTimeMs: at(2, 10) }).notify).toEqual({ kind: 'blank' })
    expect(plan({ dueTimeMs: at(5, 0) }).notify).toEqual({ kind: 'blank' })
    expect(plan().notify).toEqual({ kind: 'blank' })
  })
})
