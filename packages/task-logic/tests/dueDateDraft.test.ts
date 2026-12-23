import { assign, cloneDeep } from 'lodash'
import { describe, expect, it } from 'vitest'

import {
  applyDueDateCommit,
  applyDueDateDismiss,
  applyDueDateOpen,
  createDueDateSession,
  type DueDateDraftTarget,
  type DueDateDraftValues,
} from '../composer'

function values(overrides?: Partial<DueDateDraftValues>): DueDateDraftValues {
  return assign(
    {
      dueDate: new Date('2026-01-15T10:00:00'),
      dueTime: new Date('2026-01-15T14:30:00'),
      recurrenceRrule: 'FREQ=WEEKLY',
      hasDueDate: true,
    },
    overrides,
  )
}

function memoryTarget(initial: DueDateDraftValues): DueDateDraftTarget & { current: () => DueDateDraftValues } {
  let stored = cloneDeep(initial)
  return {
    read: () => cloneDeep(stored),
    apply: (next) => {
      stored = cloneDeep(next)
    },
    current: () => stored,
  }
}

describe('applyDueDateOpen', () => {
  it('begins a draft against the form target and seeds today without writing the form', () => {
    const now = new Date('2026-08-21T15:30:45.123').getTime()
    const original = values({
      dueDate: new Date('2026-01-01T00:00:00'),
      dueTime: new Date('2026-01-01T00:00:00'),
      recurrenceRrule: null,
      hasDueDate: false,
    })
    const target = memoryTarget(original)
    const session = createDueDateSession()

    const draft = applyDueDateOpen(session, target, { now })

    expect(draft.staged.hasDueDate).toBe(true)
    expect(draft.staged.recurrenceRrule).toBeNull()
    expect(draft.staged.dueDate.getFullYear()).toBe(2026)
    expect(draft.staged.dueDate.getMonth()).toBe(7)
    expect(draft.staged.dueDate.getDate()).toBe(21)
    expect(draft.staged.dueTime.getHours()).toBe(0)
    expect(draft.staged.dueTime.getMinutes()).toBe(0)
    expect(draft.staged.dueTime.getSeconds()).toBe(0)
    expect(draft.staged.dueTime.getMilliseconds()).toBe(0)
    expect(target.current()).toEqual(original)
    expect(session.draft).toBe(draft)

    applyDueDateCommit(session)
    expect(target.current().hasDueDate).toBe(true)
    expect(target.current().dueDate.getDate()).toBe(21)
    expect(target.current().dueTime.getHours()).toBe(0)
    expect(target.current().recurrenceRrule).toBeNull()
  })

  it('keeps the live draft when applied again before dismiss', () => {
    const original = values()
    const target = memoryTarget(original)
    const session = createDueDateSession()
    const first = applyDueDateOpen(session, target)

    first.setRecurrenceRrule('FREQ=DAILY')
    const second = applyDueDateOpen(session, target)

    expect(second).toBe(first)
    expect(second.staged.recurrenceRrule).toBe('FREQ=DAILY')
    expect(target.current()).toEqual(original)
  })

  it('begins a fresh draft after dismiss', () => {
    const original = values()
    const target = memoryTarget(original)
    const session = createDueDateSession()
    applyDueDateOpen(session, target).setRecurrenceRrule('FREQ=DAILY')
    applyDueDateDismiss(session)

    const draft = applyDueDateOpen(session, target)
    expect(draft.staged.recurrenceRrule).toBe('FREQ=WEEKLY')
    expect(target.current()).toEqual(original)
  })
})

describe('applyDueDateDismiss', () => {
  it('discards staged mutations, restores the snapshot, and tears down', () => {
    const original = values()
    const target = memoryTarget(original)
    const session = createDueDateSession()
    const draft = applyDueDateOpen(session, target)

    draft.setDueDate(new Date('2026-03-01T09:00:00'))
    draft.setDueTime(new Date('2026-03-01T09:00:00'))
    draft.setRecurrenceRrule('FREQ=DAILY')
    expect(draft.staged.recurrenceRrule).toBe('FREQ=DAILY')
    expect(target.current()).toEqual(original)

    applyDueDateDismiss(session)

    expect(target.current()).toEqual(original)
    expect(session.draft).toBeNull()
  })
})

describe('applyDueDateCommit', () => {
  it('writes staged date, time, and recurrence to the form', () => {
    const original = values()
    const target = memoryTarget(original)
    const session = createDueDateSession()
    const draft = applyDueDateOpen(session, target)
    draft.setDueDate(new Date('2026-04-02T00:00:00'))
    draft.setDueTime(new Date('2026-04-02T18:15:00'))
    draft.setRecurrenceRrule('FREQ=DAILY')

    applyDueDateCommit(session)

    expect(target.current()).toEqual(draft.staged)
    expect(session.draft).toBe(draft)
  })

  it('keeps the committed draft when dismiss follows', () => {
    const original = values()
    const target = memoryTarget(original)
    const session = createDueDateSession()
    const draft = applyDueDateOpen(session, target)
    draft.setRecurrenceRrule('FREQ=MONTHLY')

    applyDueDateCommit(session)
    applyDueDateDismiss(session)

    expect(target.current().recurrenceRrule).toBe('FREQ=MONTHLY')
    expect(target.current().dueDate).toEqual(original.dueDate)
    expect(target.current().dueTime).toEqual(original.dueTime)
    expect(session.draft).toBeNull()
  })

  it('Save without a due commits midnight today and drops recurrence', () => {
    const now = new Date('2026-08-21T15:30:00').getTime()
    const target = memoryTarget(values())
    const session = createDueDateSession()
    const draft = applyDueDateOpen(session, target, { now })

    draft.setRecurrenceRrule('FREQ=DAILY')
    draft.clearDue()
    applyDueDateCommit(session)
    expect(target.current().hasDueDate).toBe(false)
    expect(target.current().recurrenceRrule).toBeNull()
    expect(target.current().dueDate.getFullYear()).toBe(2026)
    expect(target.current().dueDate.getMonth()).toBe(7)
    expect(target.current().dueDate.getDate()).toBe(21)
    expect(target.current().dueDate.getHours()).toBe(0)
    expect(target.current().dueTime.getHours()).toBe(0)
    expect(target.current().dueTime.getMinutes()).toBe(0)
  })

  it('recurrence rrule is snapshotted and committed as part of the same draft', () => {
    const original = values({ recurrenceRrule: 'FREQ=WEEKLY;BYDAY=MO' })
    const target = memoryTarget(original)
    const session = createDueDateSession()
    const draft = applyDueDateOpen(session, target)

    expect(draft.staged.recurrenceRrule).toBe('FREQ=WEEKLY;BYDAY=MO')
    draft.setRecurrenceRrule('FREQ=DAILY')
    applyDueDateCommit(session)
    expect(target.current().dueDate).toEqual(original.dueDate)
    expect(target.current().dueTime).toEqual(original.dueTime)
    expect(target.current().recurrenceRrule).toBe('FREQ=DAILY')
  })
})
