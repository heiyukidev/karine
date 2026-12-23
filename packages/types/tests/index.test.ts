import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { get, includes, keys } from 'lodash'
import {
  ExternalTaskSourceKind,
  Priority,
  TaskStatus,
  TagStatus,
  closedValues,
  parseClosed,
  parseExternalTaskSourceKind,
  parsePriority,
  parseTagStatus,
  parseTaskStatus,
  priorityRank,
  type Task,
  type TaskInput,
  type Tag,
} from '../index'
import * as types from '../index'
import * as series from '../series'

const packageExports = keys(
  get(
    JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')) as {
      exports: Record<string, unknown>
    },
    'exports',
  ),
)

describe('public seam', () => {
  it('exports Task and closed vocabulary from the package root', () => {
    const task: Task = {
      id: 't1',
      title: 'Write',
      status: TaskStatus.active,
      ownerId: 'u1',
      teamId: 'team1',
      priority: Priority.Neutral,
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
      },
      externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
    }
    expect(task.id).toBe('t1')
    expect(task).not.toHaveProperty('isTemplate')
    expect(task.externalSource?.kind).toBe(ExternalTaskSourceKind.GoogleEvent)
    expect(parsePriority('High')).toBe(Priority.High)
    expect(parseTaskStatus('completed')).toBe(TaskStatus.completed)
    expect(parseTagStatus('archived')).toBe(TagStatus.archived)
    expect(parseExternalTaskSourceKind('google-event')).toBe(ExternalTaskSourceKind.GoogleEvent)
    expect(priorityRank(Priority.High)).toBe(0)
    expect(closedValues(Priority)).toContain(Priority.Neutral)
    expect(parseClosed(Priority, 'Low')).toBe(Priority.Low)
    const input: TaskInput = { title: 'Capture', teamId: 'team1' }
    expect(input.title).toBe('Capture')
    const tag: Tag = {
      id: 'tag1',
      title: 'Work',
      color: '#fff',
      status: TagStatus.active,
      ownerId: 'u1',
      teamId: 'team1',
    }
    expect(tag.id).toBe('tag1')
  })

  it('keeps Slot, Series, Catch Up, Occurrence, Tracking, and Recurrence off the package root', () => {
    expect(get(types, 'CATCH_UP_DECISION')).toBeUndefined()
    expect(get(types, 'SLOT_OUTCOME')).toBeUndefined()
    expect(get(types, 'SERIES_KIND')).toBeUndefined()
    expect(get(types, 'SERIES_SLOT_WRITE')).toBeUndefined()
    expect(get(types, 'SERIES_ADVANCE')).toBeUndefined()
    expect(get(types, 'SERIES_SLOT_MS_MODE')).toBeUndefined()
    expect(get(types, 'RRULE_FREQ')).toBeUndefined()
    expect(get(types, 'attachTracking')).toBeUndefined()
    expect(get(types, 'seriesState')).toBeUndefined()
    expect(get(types, 'slotTimeline')).toBeUndefined()
    expect(get(types, 'buildVirtualOccurrenceId')).toBeUndefined()
    expect(get(types, 'parseRruleFrequency')).toBeUndefined()
    expect(get(types, 'hasTracking')).toBeUndefined()
    expect(get(types, 'normalizeExceptionOccurrences')).toBeUndefined()
    expect(get(types, 'classifySeriesSlotWrite')).toBeUndefined()
    expect(get(types, 'catchUpAttentionForTask')).toBeUndefined()
    expect(get(types, 'getOriginalEventId')).toBeUndefined()
    expect(get(types, 'TASK_ACTIONS_CATEGORY')).toBeUndefined()
    expect(get(types, 'NOTIFICATION_ACTION_DONE')).toBeUndefined()
    expect(get(types, 'DONE_ACTION_TOKEN_FIELD')).toBeUndefined()
  })

  it('exports Slot, Recurrence, Tracking, and Occurrence identity from the Series engine', () => {
    expect(get(series, 'SLOT_OUTCOME')).toBeDefined()
    expect(get(series, 'parseSlotOutcome')).toBeDefined()
    expect(get(series, 'slotTimeline')).toBeDefined()
    expect(get(series, 'seriesSlotMs')).toBeDefined()
    expect(get(series, 'SERIES_SLOT_MS_MODE')).toBeDefined()
    expect(get(series, 'parseRruleFrequency')).toBeDefined()
    expect(get(series, 'hasTracking')).toBeDefined()
    expect(get(series, 'normalizeTrackingIntervals')).toBeDefined()
    expect(get(series, 'attachTracking')).toBeDefined()
    expect(get(series, 'occurrenceRef')).toBeDefined()
    expect(get(series, 'occurrenceId')).toBeDefined()
    expect(get(series, 'buildVirtualOccurrenceId')).toBeDefined()
    expect(get(series, 'sameSeriesRoot')).toBeDefined()
  })

  it('does not publish sibling Series internals as package exports', () => {
    expect(includes(packageExports, './series')).toBe(true)
    expect(includes(packageExports, '.')).toBe(true)
    expect(includes(packageExports, './catch-up')).toBe(true)
    expect(includes(packageExports, './google-event')).toBe(true)
    expect(includes(packageExports, './notification-action')).toBe(true)
    expect(includes(packageExports, './slot')).toBe(false)
    expect(includes(packageExports, './occurrence')).toBe(false)
    expect(includes(packageExports, './tracking')).toBe(false)
    expect(includes(packageExports, './recurrence')).toBe(false)
  })
})
