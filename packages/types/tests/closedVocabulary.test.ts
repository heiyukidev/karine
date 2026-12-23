import { describe, expect, it } from 'vitest'
import {
  closedValues,
  ExternalTaskSourceKind,
  parseClosed,
  parseExternalTaskSourceKind,
  parsePriority,
  parseTagStatus,
  parseTaskStatus,
  Priority,
  priorityRank,
  TagStatus,
  TaskStatus,
} from '../index'
import { SLOT_OUTCOME } from '../series'

describe('parseClosed', () => {
  it('returns the known member', () => {
    expect(parseClosed(Priority, 'High')).toBe(Priority.High)
  })

  it('returns the fallback for an unknown member', () => {
    expect(parseClosed(Priority, 'urgent', Priority.Neutral)).toBe(Priority.Neutral)
  })

  it('returns undefined for an unknown member without a fallback', () => {
    expect(parseClosed(Priority, 'urgent')).toBeUndefined()
  })
})

describe('parsePriority', () => {
  it('returns the known member for a Priority string', () => {
    expect(parsePriority('High')).toBe(Priority.High)
    expect(parsePriority('Low')).toBe(Priority.Low)
    expect(parsePriority('Medium')).toBe(Priority.Medium)
    expect(parsePriority('Neutral')).toBe(Priority.Neutral)
  })

  it('falls back to Neutral for unknown, null, and non-string values', () => {
    expect(parsePriority('urgent')).toBe(Priority.Neutral)
    expect(parsePriority(null)).toBe(Priority.Neutral)
    expect(parsePriority(3)).toBe(Priority.Neutral)
    expect(parsePriority({ level: 'High' })).toBe(Priority.Neutral)
  })
})

describe('parseTaskStatus', () => {
  it('returns the known member for a TaskStatus string', () => {
    expect(parseTaskStatus('completed')).toBe(TaskStatus.completed)
    expect(parseTaskStatus('archived')).toBe(TaskStatus.archived)
    expect(parseTaskStatus('deleted')).toBe(TaskStatus.deleted)
    expect(parseTaskStatus('active')).toBe(TaskStatus.active)
  })

  it('falls back to active for unknown, null, and non-string values', () => {
    expect(parseTaskStatus('done')).toBe(TaskStatus.active)
    expect(parseTaskStatus(null)).toBe(TaskStatus.active)
    expect(parseTaskStatus(1)).toBe(TaskStatus.active)
    expect(parseTaskStatus({ status: 'completed' })).toBe(TaskStatus.active)
  })
})

describe('parseTagStatus', () => {
  it('returns the known member for a TagStatus string', () => {
    expect(parseTagStatus('archived')).toBe(TagStatus.archived)
    expect(parseTagStatus('deleted')).toBe(TagStatus.deleted)
    expect(parseTagStatus('active')).toBe(TagStatus.active)
  })

  it('falls back to active for unknown, null, and non-string values', () => {
    expect(parseTagStatus('inactive')).toBe(TagStatus.active)
    expect(parseTagStatus(null)).toBe(TagStatus.active)
    expect(parseTagStatus(false)).toBe(TagStatus.active)
    expect(parseTagStatus({ status: 'archived' })).toBe(TagStatus.active)
  })
})

describe('parseExternalTaskSourceKind', () => {
  it('returns Google Event for the stable kind key', () => {
    expect(parseExternalTaskSourceKind('google-event')).toBe(ExternalTaskSourceKind.GoogleEvent)
  })

  it('returns undefined for unknown, null, and non-string values', () => {
    expect(parseExternalTaskSourceKind('slack')).toBeUndefined()
    expect(parseExternalTaskSourceKind(null)).toBeUndefined()
    expect(parseExternalTaskSourceKind(1)).toBeUndefined()
    expect(parseExternalTaskSourceKind({ kind: 'google-event' })).toBeUndefined()
  })
})

describe('priorityRank', () => {
  it('ranks High, Medium, and Low as 0, 1, and 2', () => {
    expect(priorityRank('High')).toBe(0)
    expect(priorityRank('Medium')).toBe(1)
    expect(priorityRank('Low')).toBe(2)
  })

  it('ranks Neutral, unknown, and undefined as 3', () => {
    expect(priorityRank('Neutral')).toBe(3)
    expect(priorityRank('urgent')).toBe(3)
    expect(priorityRank(undefined)).toBe(3)
  })
})

describe('closedValues', () => {
  it('returns Priority members in Neutral, Low, Medium, High order', () => {
    expect(closedValues(Priority)).toEqual(['Neutral', 'Low', 'Medium', 'High'])
  })

  it('returns SlotOutcome members pending, completed, and missed', () => {
    expect(closedValues(SLOT_OUTCOME)).toEqual(['pending', 'completed', 'missed'])
  })
})
