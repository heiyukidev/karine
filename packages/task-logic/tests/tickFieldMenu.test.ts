import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { filter, map } from 'lodash'
import { Priority } from '@karine/types'
import {
  applyTickField,
  planTaskFieldWrite,
  planTickMenu,
  readTaskFields,
  resolveCaptureDraftFields,
  tickCommandGuard,
  touchFor,
  type TaskFieldTouch,
  type TaskFields,
  type TickFieldCommand,
} from '../tick-menu'

const TIMEZONE = 'Europe/Paris'
const NOW = DateTime.fromObject({ year: 2026, month: 9, day: 4, hour: 14, minute: 30 }, { zone: TIMEZONE })
const CLOCK = { nowMs: NOW.toMillis(), timezone: TIMEZONE }

function at(day: number, hour = 0, minute = 0): number {
  return DateTime.fromObject({ year: 2026, month: 9, day, hour, minute }, { zone: TIMEZONE }).toMillis()
}

function fields(overrides?: Partial<TaskFields>): TaskFields {
  return {
    due: { kind: 'none' },
    priority: Priority.Neutral,
    tagIds: [],
    teamId: 'inbox',
    ...overrides,
  }
}

function on(day: number, hour = 0, minute = 0, repeat: string | null = null): TaskFields {
  return fields({ due: { kind: 'on', dueTimeMs: at(day, hour, minute), repeat } })
}

const untouched = (): TaskFieldTouch => ({ due: false, repeat: false, priority: false, team: false })

function dueOf(next: TaskFields): { dueTimeMs: number; repeat: string | null } {
  if (next.due.kind !== 'on') throw new Error('expected a due')
  return { dueTimeMs: next.due.dueTimeMs, repeat: next.due.repeat }
}

describe('readTaskFields', () => {
  it('drops a stray rrule when the task has no due', () => {
    const read = readTaskFields({
      values: {
        dueDate: new Date(at(4)),
        dueTime: new Date(2000, 0, 1, 16, 30),
        recurrenceRrule: 'FREQ=DAILY',
        priority: Priority.Neutral,
        tagIds: ['a'],
        teamId: 'inbox',
      },
      hasDueDate: false,
      clock: CLOCK,
    })
    expect(read.due).toEqual({ kind: 'none' })
    expect(read.priority).toBe(Priority.Neutral)
    expect(read.tagIds).toEqual(['a'])
  })

  it('keeps a timed due and its repeat', () => {
    const read = readTaskFields({
      values: {
        dueDate: new Date(at(4)),
        dueTime: new Date(2000, 0, 1, 16, 30),
        recurrenceRrule: 'FREQ=DAILY',
        priority: Priority.High,
        tagIds: [],
        teamId: 'inbox',
      },
      hasDueDate: true,
      clock: CLOCK,
    })
    expect(read.due).toEqual({ kind: 'on', dueTimeMs: at(4, 16, 30), repeat: 'FREQ=DAILY' })
    expect(read.priority).toBe(Priority.High)
  })
})

describe('applyTickField', () => {
  it('keeps a non-midnight wall clock when the day changes', () => {
    const next = applyTickField(on(4, 16, 30, 'FREQ=DAILY'), { type: 'setDay', dayStartMs: at(10) }, CLOCK)
    expect(dueOf(next)).toEqual({ dueTimeMs: at(10, 16, 30), repeat: 'FREQ=DAILY' })
  })

  it('leaves a midnight due at midnight', () => {
    const next = applyTickField(on(4, 0, 0), { type: 'setDay', dayStartMs: at(10) }, CLOCK)
    expect(dueOf(next).dueTimeMs).toBe(at(10))
  })

  it('clears the due for no date and for clear', () => {
    expect(applyTickField(on(4, 16, 30, 'FREQ=DAILY'), { type: 'setQuick', quick: 'none' }, CLOCK).due).toEqual({
      kind: 'none',
    })
    expect(applyTickField(on(4), { type: 'clearDue' }, CLOCK).due).toEqual({ kind: 'none' })
  })

  it('moves today, tomorrow, and plus seven while keeping the clock', () => {
    const timed = on(1, 16, 30)
    expect(dueOf(applyTickField(timed, { type: 'setQuick', quick: 'today' }, CLOCK)).dueTimeMs).toBe(at(4, 16, 30))
    expect(dueOf(applyTickField(timed, { type: 'setQuick', quick: 'tomorrow' }, CLOCK)).dueTimeMs).toBe(at(5, 16, 30))
    expect(dueOf(applyTickField(timed, { type: 'setQuick', quick: 'plus7' }, CLOCK)).dueTimeMs).toBe(at(11, 16, 30))
  })

  it('anchors a time on today when there is no due', () => {
    const next = applyTickField(fields(), { type: 'setTime', hour: 9, minute: 15 }, CLOCK)
    expect(dueOf(next).dueTimeMs).toBe(at(4, 9, 15))
  })

  it('snaps a timed due to local midnight and ignores clear when there is no due', () => {
    expect(dueOf(applyTickField(on(4, 16, 30, 'FREQ=DAILY'), { type: 'clearTime' }, CLOCK))).toEqual({
      dueTimeMs: at(4),
      repeat: 'FREQ=DAILY',
    })
    expect(applyTickField(fields(), { type: 'clearTime' }, CLOCK)).toEqual(fields())
  })

  it('anchors a repeat on today when there is no due and keeps an existing due', () => {
    const anchored = applyTickField(fields(), { type: 'setRecurrence', rrule: 'FREQ=DAILY' }, CLOCK)
    expect(dueOf(anchored)).toEqual({ dueTimeMs: at(4), repeat: 'FREQ=DAILY' })
    const kept = applyTickField(on(10, 16, 30), { type: 'setRecurrence', rrule: 'FREQ=DAILY' }, CLOCK)
    expect(dueOf(kept)).toEqual({ dueTimeMs: at(10, 16, 30), repeat: 'FREQ=DAILY' })
  })

  it('clears the repeat and leaves the date', () => {
    const next = applyTickField(on(10, 16, 30, 'FREQ=DAILY'), { type: 'clearRecurrence' }, CLOCK)
    expect(dueOf(next)).toEqual({ dueTimeMs: at(10, 16, 30), repeat: null })
  })

  it('adds a tag once and removes it once', () => {
    const added = applyTickField(fields({ tagIds: ['a'] }), { type: 'addTag', tagId: 'a' }, CLOCK)
    expect(added.tagIds).toEqual(['a'])
    const withB = applyTickField(fields({ tagIds: ['a'] }), { type: 'addTag', tagId: 'b' }, CLOCK)
    expect(withB.tagIds).toEqual(['a', 'b'])
    expect(applyTickField(withB, { type: 'removeTag', tagId: 'b' }, CLOCK).tagIds).toEqual(['a'])
    expect(applyTickField(fields(), { type: 'removeTag', tagId: 'b' }, CLOCK).tagIds).toEqual([])
  })

  it('toggles a tag back to the previous ids', () => {
    const once = applyTickField(fields({ tagIds: ['a'] }), { type: 'toggleTag', tagId: 'a' }, CLOCK)
    const twice = applyTickField(once, { type: 'toggleTag', tagId: 'a' }, CLOCK)
    expect(twice.tagIds).toEqual(['a'])
  })
})

describe('planTaskFieldWrite', () => {
  const snapshotFor = (next: TaskFields, hasDueDate: boolean) => ({
    values: {
      dueDate: new Date(next.due.kind === 'on' ? next.due.dueTimeMs : at(4)),
      dueTime: new Date(2000, 0, 1, 0, 0),
      recurrenceRrule: next.due.kind === 'on' ? next.due.repeat : 'FREQ=DAILY',
      priority: next.priority,
      tagIds: [...next.tagIds],
      teamId: next.teamId,
    },
    hasDueDate,
  })

  it('returns due for a schedule command and patch for priority, tags, and list', () => {
    const base = fields()
    const due = planTaskFieldWrite({
      snapshot: snapshotFor(base, false),
      command: { type: 'setQuick', quick: 'tomorrow' },
      clock: CLOCK,
    })
    expect(due.kind).toBe('due')
    if (due.kind === 'due') {
      expect(due.due.hasDueDate).toBe(true)
      expect(due.due.dueDate.getTime()).toBe(at(5))
    }

    const priority = planTaskFieldWrite({
      snapshot: snapshotFor(base, false),
      command: { type: 'setPriority', priority: Priority.High },
      clock: CLOCK,
    })
    expect(priority).toEqual({ kind: 'patch', patch: { priority: Priority.High } })

    const tags = planTaskFieldWrite({
      snapshot: snapshotFor(base, false),
      command: { type: 'addTag', tagId: 'work' },
      clock: CLOCK,
    })
    expect(tags).toEqual({ kind: 'patch', patch: { tagIds: ['work'] } })

    const list = planTaskFieldWrite({
      snapshot: snapshotFor(base, false),
      command: { type: 'setTeam', teamId: 'home' },
      clock: CLOCK,
    })
    expect(list).toEqual({ kind: 'patch', patch: { teamId: 'home' } })
  })

  it('clearDue and no date clear a repeating due in one schedule', () => {
    const repeating = on(4, 8, 0, 'FREQ=DAILY')
    expect(applyTickField(repeating, { type: 'clearDue' }, CLOCK).due).toEqual({ kind: 'none' })
    expect(applyTickField(repeating, { type: 'setQuick', quick: 'none' }, CLOCK).due).toEqual({ kind: 'none' })
    const cleared = (command: TickFieldCommand) =>
      planTaskFieldWrite({
        snapshot: snapshotFor(repeating, true),
        command,
        clock: CLOCK,
      })
    const clearDue = cleared({ type: 'clearDue' })
    const noDate = cleared({ type: 'setQuick', quick: 'none' })
    expect(clearDue.kind).toBe('due')
    expect(noDate.kind).toBe('due')
    if (clearDue.kind !== 'due' || noDate.kind !== 'due') return
    expect(clearDue.due.hasDueDate).toBe(false)
    expect(clearDue.due.recurrenceRrule).toBeNull()
    expect(noDate.due.hasDueDate).toBe(false)
    expect(noDate.due.recurrenceRrule).toBeNull()
  })

  it('plans noop for a second remove', () => {
    const base = fields({ tagIds: ['a'] })
    const write = planTaskFieldWrite({
      snapshot: snapshotFor(base, false),
      command: { type: 'removeTag', tagId: 'missing' },
      clock: CLOCK,
    })
    expect(write).toEqual({ kind: 'noop' })
  })
})

describe('planTickMenu', () => {
  it('stamps setDay on a calendar cell and clearRecurrence on the selected preset', () => {
    const view = planTickMenu({
      kind: 'date',
      page: 'calendar',
      anchorMs: at(4),
      fields: on(4, 0, 0, 'FREQ=DAILY'),
      clock: CLOCK,
    })
    expect(view.kind).toBe('date')
    if (view.kind !== 'date') return
    const selected = filter(view.cells, (cell) => cell.selected)
    expect(selected).toHaveLength(1)
    expect(selected[0]?.command).toEqual({ type: 'setDay', dayStartMs: at(4) })
    const daily = filter(view.repeatRows, (choice) => choice.id === 'daily')
    expect(daily[0]?.label).toBe('Daily')
    expect(daily[0]?.command).toEqual({ type: 'clearRecurrence' })
    const weekly = filter(view.repeatRows, (choice) => choice.id === 'weekly')
    expect(weekly[0]?.label).toBe('Weekly (Friday)')
    expect(weekly[0]?.command.type).toBe('setRecurrence')
    expect(view.clearTime).toBeNull()
  })

  it('adds a selected custom repeat row that clears the rule', () => {
    const view = planTickMenu({
      kind: 'date',
      page: 'repeat',
      anchorMs: at(4),
      fields: on(4, 0, 0, 'FREQ=WEEKLY;INTERVAL=2'),
      clock: CLOCK,
    })
    if (view.kind !== 'date') throw new Error('expected date')
    const custom = filter(view.repeatRows, (choice) => choice.selected)
    expect(custom).toHaveLength(1)
    expect(custom[0]?.label).toBe('Biweekly')
    expect(custom[0]?.command).toEqual({ type: 'clearRecurrence' })
  })

  it('labels Neutral as None', () => {
    const view = planTickMenu({ kind: 'priority', fields: fields() })
    if (view.kind !== 'priority') throw new Error('expected priority')
    expect(map(view.flags, (flag) => flag.label)).toEqual(['High', 'Medium', 'Low', 'None'])
    expect(view.flags[3]?.command).toEqual({ type: 'setPriority', priority: Priority.Neutral })
    expect(view.flags[3]?.selected).toBe(true)
  })

  it('stamps remove on pills, add on the sidebar, and toggle on quick-add', () => {
    const tags = [
      { id: 'a', title: 'Work' },
      { id: 'b', title: 'Home' },
    ]
    const current = fields({ tagIds: ['a'] })
    const pills = planTickMenu({ kind: 'pills', fields: current, tags })
    if (pills.kind !== 'pills') throw new Error('expected pills')
    expect(pills.pills).toEqual([{ tag: tags[0], command: { type: 'removeTag', tagId: 'a' } }])

    const sidebar = planTickMenu({ kind: 'tags', query: '', surface: 'sidebar', fields: current, tags })
    if (sidebar.kind !== 'tags') throw new Error('expected tags')
    expect(map(sidebar.rows, (row) => row.command)).toEqual([{ type: 'addTag', tagId: 'b' }])

    const quick = planTickMenu({ kind: 'tags', query: '', surface: 'quick-add', fields: current, tags })
    if (quick.kind !== 'tags') throw new Error('expected tags')
    expect(map(quick.rows, (row) => row.command.type)).toEqual(['toggleTag', 'toggleTag'])
    expect(quick.rows[0]?.selected).toBe(true)
  })
})

describe('tickCommandGuard', () => {
  it('splits schedule commands from google field commands', () => {
    const schedule: TickFieldCommand = { type: 'setDay', dayStartMs: at(4) }
    const fieldsCommand: TickFieldCommand = { type: 'setPriority', priority: Priority.Low }
    expect(tickCommandGuard(schedule)).toBe('schedule')
    expect(tickCommandGuard(fieldsCommand)).toBe('googleFields')
    expect(tickCommandGuard({ type: 'removeTag', tagId: 'a' })).toBe('googleFields')
  })
})

describe('resolveCaptureDraftFields', () => {
  it('uses a touched due and otherwise the parsed due', () => {
    const menu = on(10, 9, 0)
    const touched = resolveCaptureDraftFields({
      menu,
      touched: { ...untouched(), due: true },
      parsed: { dueTimeMs: at(5), tagIds: [] },
      clock: CLOCK,
    })
    expect(dueOf(touched).dueTimeMs).toBe(at(10, 9, 0))

    const parsed = resolveCaptureDraftFields({
      menu: fields(),
      touched: untouched(),
      parsed: { dueTimeMs: at(5, 16, 0), tagIds: [] },
      clock: CLOCK,
    })
    expect(dueOf(parsed).dueTimeMs).toBe(at(5, 16, 0))
  })

  it('replaces the repeat on the shown due and anchors today when that due is none', () => {
    const replaced = resolveCaptureDraftFields({
      menu: on(4, 0, 0, 'FREQ=WEEKLY'),
      touched: { ...untouched(), repeat: true },
      parsed: { dueTimeMs: at(8), tagIds: [] },
      clock: CLOCK,
    })
    expect(dueOf(replaced)).toEqual({ dueTimeMs: at(8), repeat: 'FREQ=WEEKLY' })

    const anchored = resolveCaptureDraftFields({
      menu: on(4, 0, 0, 'FREQ=DAILY'),
      touched: { ...untouched(), repeat: true },
      parsed: { tagIds: [] },
      clock: CLOCK,
    })
    expect(dueOf(anchored)).toEqual({ dueTimeMs: at(4), repeat: 'FREQ=DAILY' })
  })

  it('keeps Neutral when nothing is selected and prefers a touched priority', () => {
    const none = resolveCaptureDraftFields({
      menu: fields(),
      touched: untouched(),
      parsed: { tagIds: [] },
      clock: CLOCK,
    })
    expect(none.priority).toBe(Priority.Neutral)

    const touched = resolveCaptureDraftFields({
      menu: fields({ priority: Priority.High }),
      touched: { ...untouched(), priority: true },
      parsed: { priority: Priority.Low, tagIds: [] },
      clock: CLOCK,
    })
    expect(touched.priority).toBe(Priority.High)
  })

  it('unions tags and lets a touched list win', () => {
    const next = resolveCaptureDraftFields({
      menu: fields({ tagIds: ['a'], teamId: 'home' }),
      touched: { ...untouched(), team: true },
      parsed: { tagIds: ['a', 'b'], teamId: 'work' },
      clock: CLOCK,
    })
    expect(next.tagIds).toEqual(['a', 'b'])
    expect(next.teamId).toBe('home')
  })
})

describe('touchFor', () => {
  it('touches due for a day command and also for a repeat that anchors a missing due', () => {
    const day = touchFor(untouched(), { type: 'setDay', dayStartMs: at(4) }, fields())
    expect(day.due).toBe(true)
    expect(day.repeat).toBe(false)

    const anchored = touchFor(untouched(), { type: 'setRecurrence', rrule: 'FREQ=DAILY' }, fields())
    expect(anchored).toMatchObject({ due: true, repeat: true })

    const kept = touchFor(untouched(), { type: 'setRecurrence', rrule: 'FREQ=DAILY' }, on(4))
    expect(kept.due).toBe(false)
    expect(kept.repeat).toBe(true)

    const tag = touchFor(untouched(), { type: 'removeTag', tagId: 'a' }, fields())
    expect(tag).toEqual(untouched())
  })
})
