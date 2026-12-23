import { DateTime } from 'luxon'
import { last } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import {
  editTaskReminderRow,
  newTaskReminderDraft,
  planHabitReminderSection,
  planReminderSection,
  planTaskReminderWrite,
  taskReminderDraftAt,
  type ReminderRowState,
  type SavedReminder,
  type TaskReminderEdit,
  type TaskReminderNotify,
  type TaskReminderRowState,
  type TaskReminderSchedule,
} from '@karine/task-logic/reminder-chrome'
import { createReminderRows, type ReminderRowKind, type ReminderRowsPorts } from '@/logic/reminderRows'

const TIMEZONE = 'Europe/Paris'
const DUE_AT_FIVE = DateTime.fromObject({ year: 2026, month: 10, day: 29, hour: 17 }, { zone: TIMEZONE }).toMillis()

const setup = (overrides: Partial<ReminderRowsPorts> = {}) => {
  const localChanges: ReminderRowState[][] = []
  let keys = 0
  const ports: ReminderRowsPorts = {
    create: vi.fn(async () => 'reminder-new'),
    update: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    failed: vi.fn(),
    newKey: () => `draft-${++keys}`,
    onLocalChange: (local) => localChanges.push(local),
    ...overrides,
  }
  const plan = (saved: SavedReminder[] = [], dueTimeMs: number | null = null) =>
    planReminderSection({
      saved,
      local: local(),
      isComplete: false,
      dueTimeMs,
      timezone: TIMEZONE,
      bannerDismissed: false,
    })
  const local = () => last(localChanges) ?? []
  return { ports, rows: createReminderRows(ports), plan, local }
}

describe('createReminderRows', () => {
  it('Notify saves one every-day Reminder at a time-specific Due clock', async () => {
    const { ports, rows, plan } = setup()
    expect(plan([], DUE_AT_FIVE).showCutoverBanner).toBe(true)

    expect(rows.notify(plan([], DUE_AT_FIVE).notify)).toBeNull()
    await vi.waitFor(() => expect(ports.create).toHaveBeenCalledOnce())
    expect(ports.create).toHaveBeenCalledWith({ hour: 17, minute: 0, days: { kind: 'every_day' } })
  })

  it('Notify opens a blank row when Due has no clock, and the blank row stays off the server', () => {
    const { ports, rows, plan } = setup()
    const key = rows.notify(plan().notify)

    expect(key).toBe('draft-1')
    expect(plan().rows).toMatchObject([{ key, canFire: false, warning: false, label: 'Pick a time.' }])
    expect(ports.create).not.toHaveBeenCalled()
  })

  it('creates a blank row once it gets a clock', async () => {
    const { ports, rows, plan } = setup()
    rows.addBlankRow()
    rows.edit(plan().rows[0], { kind: 'time', value: '08:30' })

    await vi.waitFor(() =>
      expect(ports.create).toHaveBeenCalledWith({ hour: 8, minute: 30, days: { kind: 'every_day' } }),
    )
  })

  it('does not save a row that has no day, and says it cannot fire', async () => {
    const saved: SavedReminder[] = [{ _id: 'r1', hour: 9, minute: 0, days: { kind: 'weekdays', days: [2] } }]
    const { ports, rows, plan } = setup()
    rows.edit(plan(saved).rows[0], { kind: 'weekday', weekday: 2 })

    expect(ports.update).not.toHaveBeenCalled()
    expect(plan(saved).rows[0].label).toBe('Cannot fire. Pick a day.')
  })

  it('removes a saved Reminder and reports a failed write', async () => {
    const saved: SavedReminder[] = [{ _id: 'r1', hour: 9, minute: 0, days: { kind: 'every_day' } }]
    const { ports, rows, plan } = setup({ remove: vi.fn(async () => Promise.reject(new Error('Not the Owner'))) })
    await rows.removeRow(plan(saved).rows[0])

    expect(ports.remove).toHaveBeenCalledWith('r1')
    expect(ports.failed).toHaveBeenCalledWith('Not the Owner')
  })
})

describe('createReminderRows for a Habit', () => {
  const habitPlan = (saved: SavedReminder[], local: ReminderRowState[], count = 1) =>
    planHabitReminderSection({ saved, local, phase: 'active', count, target: 3, period: 'this week' })

  it('adds, edits and removes a Habit Reminder under the period status sentence', async () => {
    const { ports, rows: habitRows, local } = setup()
    const current = (saved: SavedReminder[] = []) => habitPlan(saved, local())
    expect(current().statusSentence).toBeNull()

    habitRows.addBlankRow()
    expect(current().statusSentence).toBe('Fires until 3 this week. 1/3 so far.')
    habitRows.edit(current().rows[0], { kind: 'time', value: '07:15' })
    await vi.waitFor(() =>
      expect(ports.create).toHaveBeenCalledWith({ hour: 7, minute: 15, days: { kind: 'every_day' } }),
    )

    const saved: SavedReminder[] = [{ _id: 'reminder-new', hour: 7, minute: 15, days: { kind: 'every_day' } }]
    await vi.waitFor(() => expect(current(saved).rows).toHaveLength(1))
    habitRows.edit(current(saved).rows[0], { kind: 'weekday', weekday: 7 })
    await vi.waitFor(() =>
      expect(ports.update).toHaveBeenCalledWith('reminder-new', {
        hour: 7,
        minute: 15,
        days: { kind: 'weekdays', days: [1, 2, 3, 4, 5, 6] },
      }),
    )

    await habitRows.removeRow(current(saved).rows[0])
    expect(ports.remove).toHaveBeenCalledWith('reminder-new')
  })

  it('says the Reminder is quiet once the period target is met', () => {
    const saved: SavedReminder[] = [{ _id: 'r1', hour: 9, minute: 0, days: { kind: 'every_day' } }]
    expect(habitPlan(saved, [], 3).statusSentence).toBe(
      'Quiet for the rest of this week. 3/3 met. Fires again if a check is undone.',
    )
  })
})

describe('createReminderRows for a Task', () => {
  const kind: ReminderRowKind<TaskReminderRowState, TaskReminderEdit, TaskReminderSchedule, TaskReminderNotify> = {
    plan: (row) => {
      const write = planTaskReminderWrite(row, TIMEZONE)
      if (write.kind === 'hold') return write
      return write.kind === 'create'
        ? { kind: 'create', payload: write.schedule }
        : { kind: 'update', reminderId: write.reminderId, payload: write.schedule }
    },
    edit: editTaskReminderRow,
    draft: (key) => newTaskReminderDraft(key, DUE_AT_FIVE, TIMEZONE),
    notifyDraft: (key, action) => taskReminderDraftAt(key, action.at, TIMEZONE),
  }

  const setupTask = () => {
    const localChanges: TaskReminderRowState[][] = []
    const ports: ReminderRowsPorts<TaskReminderRowState, TaskReminderSchedule> = {
      create: vi.fn(async () => 'reminder-new'),
      update: vi.fn(async () => undefined),
      remove: vi.fn(async () => undefined),
      failed: vi.fn(),
      newKey: () => 'draft-1',
      onLocalChange: (local) => localChanges.push(local),
    }
    return { ports, rows: createReminderRows(ports, kind), local: () => last(localChanges) ?? [] }
  }

  it('Notify saves a one-shot at a future time-specific start', async () => {
    const { ports, rows } = setupTask()
    expect(rows.notify({ kind: 'add', at: DUE_AT_FIVE })).toBeNull()
    await vi.waitFor(() => expect(ports.create).toHaveBeenCalledOnce())
    expect(ports.create).toHaveBeenCalledWith(expect.objectContaining({ at: DUE_AT_FIVE, untilDone: false }))
  })

  it('holds a blank row until it has a time, then saves it once', async () => {
    const { ports, rows, local } = setupTask()
    rows.addBlankRow()
    expect(ports.create).not.toHaveBeenCalled()
    rows.edit(local()[0], { kind: 'time', value: '17:00' })
    await vi.waitFor(() => expect(ports.create).toHaveBeenCalledOnce())
    expect(ports.create).toHaveBeenCalledWith(expect.objectContaining({ at: DUE_AT_FIVE, untilDone: false }))
  })
})
