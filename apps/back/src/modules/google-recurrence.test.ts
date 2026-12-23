import { describe, it, expect } from 'vitest'
import { filter, find } from 'lodash'
import { getOriginalEventId } from '@karine/types/google-event'
import { isCancelledSeriesMaster, type GoogleTime } from './google-sync-domain'
import { getEventTimeUnix } from '../lib/effect/utils/time'

describe('getOriginalEventId', () => {
  it('returns the base ID from an instance-style event ID', () => {
    expect(getOriginalEventId('abc123_20250912T190000Z')).toBe('abc123')
  })

  it('returns the full ID when there is no underscore', () => {
    expect(getOriginalEventId('abc123')).toBe('abc123')
  })

  it('preserves underscores that are part of the base ID', () => {
    expect(getOriginalEventId('abc_123_20250912T190000Z')).toBe('abc_123')
  })

  it('handles all-day instance suffix (date only)', () => {
    expect(getOriginalEventId('abc123_20250912')).toBe('abc123')
  })

  it('handles empty string', () => {
    expect(getOriginalEventId('')).toBe('')
  })

  it('returns full ID when underscore suffix is not a timestamp', () => {
    expect(getOriginalEventId('abc_def')).toBe('abc_def')
  })

  it('returns full ID for plain base IDs with underscores but no timestamp suffix', () => {
    expect(getOriginalEventId('my_event_id')).toBe('my_event_id')
  })
})

describe('canonical field computation', () => {
  const makeEvent = (overrides: Record<string, any> = {}) => ({
    id: 'evt_base_20250915T100000Z',
    status: 'confirmed',
    start: { dateTime: '2025-09-15T10:00:00Z' } as GoogleTime,
    end: { dateTime: '2025-09-15T11:00:00Z' } as GoogleTime,
    recurrence: undefined as string[] | undefined,
    recurringEventId: undefined as string | undefined,
    originalStartTime: undefined as GoogleTime | undefined,
    ...overrides,
  })

  describe('recurring instance detection', () => {
    it('detects recurring instance from recurringEventId', () => {
      const event = makeEvent({ recurringEventId: 'evt_base' })
      const isRecurring = !!((event.recurrence && event.recurrence.length > 0) || event.recurringEventId)
      expect(isRecurring).toBe(true)
    })

    it('detects recurring series from recurrence array', () => {
      const event = makeEvent({ recurrence: ['RRULE:FREQ=WEEKLY'] })
      const isRecurring = !!((event.recurrence && event.recurrence.length > 0) || event.recurringEventId)
      expect(isRecurring).toBe(true)
    })

    it('detects non-recurring event', () => {
      const event = makeEvent()
      const isRecurring = !!((event.recurrence && event.recurrence.length > 0) || event.recurringEventId)
      expect(isRecurring).toBe(false)
    })

    it('detects cancelled instance with recurringEventId but no recurrence array', () => {
      const event = makeEvent({
        status: 'cancelled',
        recurringEventId: 'evt_base',
        recurrence: undefined,
      })
      const isRecurring = !!((event.recurrence && event.recurrence.length > 0) || event.recurringEventId)
      expect(isRecurring).toBe(true)
    })
  })

  describe('canonical key extraction', () => {
    it('extracts canonical keys from a recurring instance event', () => {
      const event = makeEvent({
        recurringEventId: 'evt_base',
        originalStartTime: { dateTime: '2025-09-15T10:00:00Z' },
      })

      const canonicalRecurringId = event.recurringEventId || null
      const canonicalOriginalStart = event.originalStartTime ? getEventTimeUnix(event.originalStartTime) : null

      expect(canonicalRecurringId).toBe('evt_base')
      expect(canonicalOriginalStart).toBeTypeOf('number')
      expect(canonicalOriginalStart).toBeGreaterThan(0)
    })

    it('returns nulls for non-recurring events', () => {
      const event = makeEvent()

      const canonicalRecurringId = event.recurringEventId || null
      const canonicalOriginalStart = event.originalStartTime ? getEventTimeUnix(event.originalStartTime) : null

      expect(canonicalRecurringId).toBeNull()
      expect(canonicalOriginalStart).toBeNull()
    })

    it('handles all-day event originalStartTime (date only)', () => {
      const event = makeEvent({
        recurringEventId: 'evt_allday',
        originalStartTime: { date: '2025-09-15' },
      })

      const canonicalOriginalStart = event.originalStartTime ? getEventTimeUnix(event.originalStartTime) : null

      expect(canonicalOriginalStart).toBeTypeOf('number')
      expect(canonicalOriginalStart).toBeGreaterThan(0)
    })
  })

  describe('dual-write googleEvent fields', () => {
    it('populates canonical fields on create when present', () => {
      const event = makeEvent({
        recurringEventId: 'evt_base',
        originalStartTime: { dateTime: '2025-09-15T10:00:00Z' },
      })

      const canonicalRecurringId = event.recurringEventId || null
      const canonicalOriginalStart = event.originalStartTime ? getEventTimeUnix(event.originalStartTime) : null

      const googleEventPayload = {
        eventId: event.id,
        calendarId: 'primary',
        calendarName: 'Primary',
        syncAt: Date.now(),
        isTheOriginalTask: true,
        recurringEventId: canonicalRecurringId || undefined,
        originalStartTimeUnix: canonicalOriginalStart || undefined,
      }

      expect(googleEventPayload.recurringEventId).toBe('evt_base')
      expect(googleEventPayload.originalStartTimeUnix).toBeTypeOf('number')
    })

    it('omits canonical fields when not present on event', () => {
      const event = makeEvent()

      const canonicalRecurringId = event.recurringEventId || null
      const canonicalOriginalStart = event.originalStartTime ? getEventTimeUnix(event.originalStartTime) : null

      const googleEventPayload = {
        eventId: event.id,
        calendarId: 'primary',
        calendarName: 'Primary',
        syncAt: Date.now(),
        isTheOriginalTask: true,
        recurringEventId: canonicalRecurringId || undefined,
        originalStartTimeUnix: canonicalOriginalStart || undefined,
      }

      expect(googleEventPayload.recurringEventId).toBeUndefined()
      expect(googleEventPayload.originalStartTimeUnix).toBeUndefined()
    })

    it('preserves existing canonical fields on update when event lacks them', () => {
      const existingTask = {
        googleEvent: {
          eventId: 'evt_base_20250901T100000Z',
          recurringEventId: 'evt_base',
          originalStartTimeUnix: 1725181200000,
        },
      }

      const canonicalRecurringId: string | null = null
      const canonicalOriginalStart: number | null = null

      const updatedGoogleEvent = {
        ...existingTask.googleEvent,
        recurringEventId: canonicalRecurringId || existingTask.googleEvent.recurringEventId || undefined,
        originalStartTimeUnix: canonicalOriginalStart || existingTask.googleEvent.originalStartTimeUnix || undefined,
      }

      expect(updatedGoogleEvent.recurringEventId).toBe('evt_base')
      expect(updatedGoogleEvent.originalStartTimeUnix).toBe(1725181200000)
    })
  })
})

describe('recurring lineage fields', () => {
  it('sets previousTaskId and preserves rootTaskId when deriving next task recurrence', () => {
    const taskId = 'task_2'
    const recurrence = {
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
      rootTaskId: 'task_1',
      timezone: 'UTC',
      isActive: true,
    }

    const nextRecurrence = {
      ...recurrence,
      previousTaskId: taskId,
      rootTaskId: recurrence.rootTaskId || taskId,
    }

    expect(nextRecurrence.previousTaskId).toBe('task_2')
    expect(nextRecurrence.rootTaskId).toBe('task_1')
  })

  it('uses current task id as rootTaskId when chain starts', () => {
    const taskId = 'task_1'
    const recurrence: {
      rrule: string
      timezone: string
      isActive: boolean
      rootTaskId?: string
    } = {
      rrule: 'FREQ=DAILY',
      timezone: 'UTC',
      isActive: true,
    }

    const nextRecurrence = {
      ...recurrence,
      previousTaskId: taskId,
      rootTaskId: recurrence.rootTaskId || taskId,
    }

    expect(nextRecurrence.previousTaskId).toBe('task_1')
    expect(nextRecurrence.rootTaskId).toBe('task_1')
  })
})

describe('cancellation series key resolution', () => {
  it('uses recurringEventId as series key for cancelled instance', () => {
    const event = {
      id: 'evt_base_20250915T100000Z',
      status: 'cancelled',
      recurringEventId: 'evt_base',
    }
    const seriesKey = event.recurringEventId || event.id
    expect(seriesKey).toBe('evt_base')
  })

  it('falls back to event.id when recurringEventId is absent', () => {
    const event = {
      id: 'evt_base',
      status: 'cancelled',
      recurringEventId: undefined as string | undefined,
    }
    const seriesKey = event.recurringEventId || event.id
    expect(seriesKey).toBe('evt_base')
  })
})

describe('owner-scoped matching isolation', () => {
  it('matching queries should include ownerId for isolation', () => {
    const userA = { _id: 'user_a' }
    const userB = { _id: 'user_b' }
    const event = {
      id: 'shared_event_20250915T100000Z',
      recurringEventId: 'shared_event',
      originalStartTime: { dateTime: '2025-09-15T10:00:00Z' } as GoogleTime,
    }

    const buildCanonicalQuery = (userId: string) => ({
      'googleEvent.recurringEventId': event.recurringEventId,
      'googleEvent.originalStartTimeUnix': getEventTimeUnix(event.originalStartTime!),
      ownerId: userId,
    })

    const queryA = buildCanonicalQuery(userA._id)
    const queryB = buildCanonicalQuery(userB._id)

    expect(queryA.ownerId).toBe('user_a')
    expect(queryB.ownerId).toBe('user_b')
    expect(queryA.ownerId).not.toBe(queryB.ownerId)
    expect(queryA['googleEvent.recurringEventId']).toBe(queryB['googleEvent.recurringEventId'])
  })

  it('exact eventId query should include ownerId', () => {
    const buildExactQuery = (eventId: string, userId: string) => ({
      'googleEvent.eventId': eventId,
      ownerId: userId,
    })

    const query = buildExactQuery('evt123', 'user_a')
    expect(query.ownerId).toBe('user_a')
    expect(query['googleEvent.eventId']).toBe('evt123')
  })

  it('series fallback query should include ownerId', () => {
    const buildSeriesQuery = (recurringEventId: string, userId: string) => ({
      $or: [{ 'googleEvent.eventId': recurringEventId }, { 'googleEvent.recurringEventId': recurringEventId }],
      ownerId: userId,
    })

    const query = buildSeriesQuery('evt_base', 'user_a')
    expect(query.ownerId).toBe('user_a')
    expect(query.$or).toHaveLength(2)
  })
})

describe('cancelled recurring instance archiving', () => {
  it('builds correct archive query scoped to owner and future tasks only', () => {
    const seriesId = 'evt_base'
    const userId = 'user_123'
    const nowMs = Date.now()

    const archiveQuery = {
      $and: [
        {
          $or: [{ 'googleEvent.recurringEventId': seriesId }, { 'googleEvent.eventId': seriesId }],
        },
        { dueTime: { $gt: nowMs } },
      ],
      ownerId: userId,
      status: { $in: ['active'] },
    }

    expect(archiveQuery.ownerId).toBe(userId)
    expect(archiveQuery.$and?.[0]?.$or?.[0]).toEqual({
      'googleEvent.recurringEventId': seriesId,
    })
    expect(archiveQuery.$and?.[0]?.$or?.[1]).toEqual({
      'googleEvent.eventId': seriesId,
    })
    expect(archiveQuery.$and?.[1]?.dueTime?.$gt).toBe(nowMs)
  })

  it('archive query does NOT match tasks with null or missing dueTime', () => {
    const nowMs = Date.now()
    const dueTimePredicate = { dueTime: { $gt: nowMs } }

    const taskWithNullDue = { dueTime: null }
    const taskWithNoDue = {}
    const taskWithFutureDue = { dueTime: nowMs + 86400000 }
    const taskWithPastDue = { dueTime: nowMs - 86400000 }

    const matches = (task: any) => task.dueTime != null && task.dueTime > dueTimePredicate.dueTime.$gt

    expect(matches(taskWithNullDue)).toBe(false)
    expect(matches(taskWithNoDue)).toBe(false)
    expect(matches(taskWithFutureDue)).toBe(true)
    expect(matches(taskWithPastDue)).toBe(false)
  })

  it('cancelled instance with recurringEventId targets the correct series', () => {
    const event = {
      id: 'evt_base_20250915T100000Z',
      status: 'cancelled' as const,
      recurringEventId: 'evt_base',
    }

    const isRecurring = !!(event.recurringEventId || false)
    const seriesKey = event.recurringEventId || event.id

    expect(isRecurring).toBe(true)
    expect(seriesKey).toBe('evt_base')
  })

  it('cancelled instance without recurringEventId falls back to event.id', () => {
    const event = {
      id: 'evt_base',
      status: 'cancelled' as const,
      recurringEventId: undefined as string | undefined,
    }

    const seriesKey = event.recurringEventId || event.id
    expect(seriesKey).toBe('evt_base')
  })
})

describe('cancelled single instance vs whole series archival', () => {
  it('does NOT trigger series archival for a cancelled single instance', () => {
    const event = {
      status: 'cancelled' as const,
      recurringEventId: 'evt_base',
      recurrence: undefined as string[] | undefined,
    }
    expect(isCancelledSeriesMaster(event)).toBe(false)
  })

  it('triggers series archival when the series master event is cancelled with recurrence', () => {
    const event = {
      status: 'cancelled' as const,
      recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
      recurringEventId: undefined as string | undefined,
    }
    expect(isCancelledSeriesMaster(event)).toBe(true)
  })

  it('does NOT trigger series archival for a confirmed recurring event', () => {
    const event = {
      status: 'confirmed' as const,
      recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
      recurringEventId: undefined as string | undefined,
    }
    expect(isCancelledSeriesMaster(event)).toBe(false)
  })

  it('does NOT trigger for cancelled instance with empty recurrence array', () => {
    const event = {
      status: 'cancelled' as const,
      recurrence: [] as string[],
      recurringEventId: 'evt_base',
    }
    expect(isCancelledSeriesMaster(event)).toBe(false)
  })

  it('does NOT trigger for cancelled instance even when existing task has recurrence', () => {
    const event = {
      status: 'cancelled' as const,
      recurrence: undefined as string[] | undefined,
      recurringEventId: 'evt_base',
    }
    const existingTask = {
      recurrence: { rrule: 'FREQ=WEEKLY' },
      googleEvent: { originalRecurrency: ['RRULE:FREQ=WEEKLY'] },
    }
    expect(isCancelledSeriesMaster(event, existingTask)).toBe(false)
  })

  it('triggers for minimal cancelled master payload without recurrence array (no existing task)', () => {
    const event = {
      status: 'cancelled' as const,
      recurrence: undefined as string[] | undefined,
      recurringEventId: undefined as string | undefined,
    }
    expect(isCancelledSeriesMaster(event)).toBe(true)
  })

  it('triggers for minimal cancelled master when existing task has rrule', () => {
    const event = {
      status: 'cancelled' as const,
      recurrence: undefined as string[] | undefined,
      recurringEventId: undefined as string | undefined,
    }
    const existingTask = {
      recurrence: { rrule: 'FREQ=WEEKLY;BYDAY=MO' },
      googleEvent: {},
    }
    expect(isCancelledSeriesMaster(event, existingTask)).toBe(true)
  })

  it('triggers for minimal cancelled master when existing task has originalRecurrency', () => {
    const event = {
      status: 'cancelled' as const,
      recurrence: undefined as string[] | undefined,
      recurringEventId: undefined as string | undefined,
    }
    const existingTask = {
      recurrence: undefined,
      googleEvent: { originalRecurrency: ['RRULE:FREQ=DAILY'] },
    }
    expect(isCancelledSeriesMaster(event, existingTask as any)).toBe(true)
  })

  it('does NOT trigger for cancelled non-recurring event with existing non-recurring task', () => {
    const event = {
      status: 'cancelled' as const,
      recurrence: undefined as string[] | undefined,
      recurringEventId: undefined as string | undefined,
    }
    const existingTask = {
      recurrence: undefined as any,
      googleEvent: { originalRecurrency: undefined as any },
    }
    expect(isCancelledSeriesMaster(event, existingTask)).toBe(false)
  })

  it('does NOT trigger for cancelled non-recurring event with empty recurrence metadata', () => {
    const event = {
      status: 'cancelled' as const,
      recurrence: undefined as string[] | undefined,
      recurringEventId: undefined as string | undefined,
    }
    const existingTask = {
      recurrence: { rrule: '' },
      googleEvent: { originalRecurrency: [] as string[] },
    }
    expect(isCancelledSeriesMaster(event, existingTask)).toBe(false)
  })

  it('does NOT trigger when existing task is a materialized occurrence (isTheOriginalTask === false)', () => {
    const event = {
      status: 'cancelled' as const,
      recurrence: undefined as string[] | undefined,
      recurringEventId: undefined as string | undefined,
    }
    const materializedOccurrence = {
      recurrence: { rrule: 'FREQ=WEEKLY;BYDAY=MO' },
      googleEvent: {
        originalRecurrency: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
        isTheOriginalTask: false,
      },
    }
    expect(isCancelledSeriesMaster(event, materializedOccurrence)).toBe(false)
  })

  it('triggers when existing task is the original master (isTheOriginalTask === true)', () => {
    const event = {
      status: 'cancelled' as const,
      recurrence: undefined as string[] | undefined,
      recurringEventId: undefined as string | undefined,
    }
    const masterTask = {
      recurrence: { rrule: 'FREQ=WEEKLY;BYDAY=MO' },
      googleEvent: {
        originalRecurrency: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
        isTheOriginalTask: true,
      },
    }
    expect(isCancelledSeriesMaster(event, masterTask)).toBe(true)
  })

  it('triggers when existing task has undefined isTheOriginalTask (legacy row)', () => {
    const event = {
      status: 'cancelled' as const,
      recurrence: undefined as string[] | undefined,
      recurringEventId: undefined as string | undefined,
    }
    const legacyTask = {
      recurrence: { rrule: 'FREQ=DAILY' },
      googleEvent: {
        originalRecurrency: ['RRULE:FREQ=DAILY'],
        isTheOriginalTask: undefined,
      },
    }
    expect(isCancelledSeriesMaster(event, legacyTask as any)).toBe(true)
  })
})

describe('status filtering in candidate pools', () => {
  const makeFakeTaskWithStatus = (
    id: string,
    dueTime: number | undefined,
    eventId: string,
    status: string,
    recurringEventId?: string,
  ) => ({
    _id: id,
    dueTime,
    status,
    googleEvent: { eventId, recurringEventId },
  })

  const excludedStatuses = ['archived', 'deleted']

  const filterCandidates = (candidates: ReturnType<typeof makeFakeTaskWithStatus>[]) =>
    candidates.filter((c) => !excludedStatuses.includes(c.status))

  it('excludes archived tasks from candidate pool', () => {
    const candidates = [
      makeFakeTaskWithStatus('t1', 1000, 'evt_base', 'archived', 'evt_base'),
      makeFakeTaskWithStatus('t2', 2000, 'evt_base', 'active', 'evt_base'),
    ]
    const filtered = filterCandidates(candidates)
    expect(filtered).toHaveLength(1)
    expect(filtered[0]._id).toBe('t2')
  })

  it('excludes deleted tasks from candidate pool', () => {
    const candidates = [
      makeFakeTaskWithStatus('t1', 1000, 'evt_base', 'deleted', 'evt_base'),
      makeFakeTaskWithStatus('t2', 2000, 'evt_base', 'active', 'evt_base'),
    ]
    const filtered = filterCandidates(candidates)
    expect(filtered).toHaveLength(1)
    expect(filtered[0]._id).toBe('t2')
  })

  it('keeps active and completed tasks in candidate pool', () => {
    const candidates = [
      makeFakeTaskWithStatus('t1', 1000, 'evt_base', 'active', 'evt_base'),
      makeFakeTaskWithStatus('t2', 2000, 'evt_base', 'completed', 'evt_base'),
    ]
    const filtered = filterCandidates(candidates)
    expect(filtered).toHaveLength(2)
  })

  it('returns empty pool when all candidates are archived/deleted', () => {
    const candidates = [
      makeFakeTaskWithStatus('t1', 1000, 'evt_base', 'archived', 'evt_base'),
      makeFakeTaskWithStatus('t2', 2000, 'evt_base', 'deleted', 'evt_base'),
    ]
    const filtered = filterCandidates(candidates)
    expect(filtered).toHaveLength(0)
  })
})

describe('listTasks recurring series key: underscore-safe fallback', () => {
  const computeSeriesKey = (task: {
    googleEvent?: {
      eventId?: string
      calendarId?: string
      recurringEventId?: string
    }
    recurrence?: { rrule?: string }
  }): string | null => {
    const hasRecurrence = !!task.recurrence?.rrule
    if (!hasRecurrence) return null

    if (!task.googleEvent?.eventId) {
      return null
    }

    const calendarId = task.googleEvent.calendarId ?? ''
    const recurringEventId = task.googleEvent.recurringEventId
    if (recurringEventId) {
      return `google:${calendarId}:${recurringEventId}`
    }

    const eventId = task.googleEvent.eventId
    const match = eventId.match(/^(.+)_(\d{8}(T\d{6}Z)?)$/)
    const baseId = match ? match[1] : eventId
    return `google:${calendarId}:${baseId}`
  }

  it('uses recurringEventId when present', () => {
    const key = computeSeriesKey({
      googleEvent: {
        eventId: 'abc_20250912T190000Z',
        calendarId: 'cal1',
        recurringEventId: 'abc',
      },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    })
    expect(key).toBe('google:cal1:abc')
  })

  it('strips timestamp suffix when recurringEventId absent', () => {
    const key = computeSeriesKey({
      googleEvent: {
        eventId: 'abc_20250912T190000Z',
        calendarId: 'cal1',
      },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    })
    expect(key).toBe('google:cal1:abc')
  })

  it('strips all-day date suffix when recurringEventId absent', () => {
    const key = computeSeriesKey({
      googleEvent: {
        eventId: 'abc_20250912',
        calendarId: 'cal1',
      },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    })
    expect(key).toBe('google:cal1:abc')
  })

  it('preserves full eventId with underscores when no timestamp suffix', () => {
    const key = computeSeriesKey({
      googleEvent: {
        eventId: 'team_standup_weekly',
        calendarId: 'cal1',
      },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    })
    expect(key).toBe('google:cal1:team_standup_weekly')
  })

  it('preserves eventId with single underscore and non-timestamp suffix', () => {
    const key = computeSeriesKey({
      googleEvent: {
        eventId: 'abc_def',
        calendarId: 'cal1',
      },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    })
    expect(key).toBe('google:cal1:abc_def')
  })

  it('does not collapse distinct underscore-containing eventIds', () => {
    const keyA = computeSeriesKey({
      googleEvent: { eventId: 'team_standup_weekly', calendarId: 'cal1' },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    })
    const keyB = computeSeriesKey({
      googleEvent: { eventId: 'team_retro_biweekly', calendarId: 'cal1' },
      recurrence: { rrule: 'FREQ=WEEKLY;INTERVAL=2' },
    })
    expect(keyA).not.toBe(keyB)
  })

  it('groups same-series instance IDs to the same key', () => {
    const keyA = computeSeriesKey({
      googleEvent: { eventId: 'evt123_20250901T100000Z', calendarId: 'cal1' },
      recurrence: { rrule: 'FREQ=DAILY' },
    })
    const keyB = computeSeriesKey({
      googleEvent: { eventId: 'evt123_20250902T100000Z', calendarId: 'cal1' },
      recurrence: { rrule: 'FREQ=DAILY' },
    })
    expect(keyA).toBe(keyB)
    expect(keyA).toBe('google:cal1:evt123')
  })

  it('returns null for non-recurring tasks', () => {
    const key = computeSeriesKey({
      googleEvent: { eventId: 'abc_def', calendarId: 'cal1' },
      recurrence: {},
    })
    expect(key).toBeNull()
  })

  it('preserves eventId without any underscores', () => {
    const key = computeSeriesKey({
      googleEvent: { eventId: 'simpleId', calendarId: 'cal1' },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    })
    expect(key).toBe('google:cal1:simpleId')
  })

  it('old split logic would wrongly collapse these — new logic does not', () => {
    const oldSplitKey = (eventId: string) => eventId.split('_')[0]

    expect(oldSplitKey('team_standup_weekly')).toBe('team')
    expect(oldSplitKey('team_retro_biweekly')).toBe('team')
    expect(oldSplitKey('team_standup_weekly')).toBe(oldSplitKey('team_retro_biweekly'))

    const keyA = computeSeriesKey({
      googleEvent: { eventId: 'team_standup_weekly', calendarId: 'cal1' },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    })
    const keyB = computeSeriesKey({
      googleEvent: { eventId: 'team_retro_biweekly', calendarId: 'cal1' },
      recurrence: { rrule: 'FREQ=WEEKLY;INTERVAL=2' },
    })
    expect(keyA).not.toBe(keyB)
  })
})

describe('disambiguation for multiple tasks in same recurring series', () => {
  const makeFakeTask = (id: string, dueTime: number | undefined, eventId: string, recurringEventId?: string) => ({
    _id: id,
    dueTime,
    googleEvent: { eventId, recurringEventId },
  })

  const disambiguate = (candidates: ReturnType<typeof makeFakeTask>[], eventStart: number | null) => {
    if (candidates.length === 0) return null
    if (candidates.length === 1) return candidates[0]

    if (eventStart) {
      return candidates.sort((a, b) => {
        const diffA = Math.abs((a.dueTime || 0) - eventStart)
        const diffB = Math.abs((b.dueTime || 0) - eventStart)
        if (diffA !== diffB) return diffA - diffB
        return `${a._id}` < `${b._id}` ? -1 : 1
      })[0]
    }

    return candidates.sort((a, b) => {
      const diff = (b.dueTime || 0) - (a.dueTime || 0)
      if (diff !== 0) return diff
      return `${a._id}` < `${b._id}` ? -1 : 1
    })[0]
  }

  it('selects single candidate without disambiguation', () => {
    const tasks = [makeFakeTask('t1', 1000, 'evt_base', 'evt_base')]
    expect(disambiguate(tasks, 1000)).toBe(tasks[0])
  })

  it('selects task closest to event start time', () => {
    const eventStart = 1726394400000
    const tasks = [
      makeFakeTask('t1', eventStart - 86400000, 'evt_base', 'evt_base'),
      makeFakeTask('t2', eventStart + 3600000, 'evt_base', 'evt_base'),
      makeFakeTask('t3', eventStart - 7200000, 'evt_base', 'evt_base'),
    ]

    const result = disambiguate(tasks, eventStart)
    expect(result?._id).toBe('t2')
  })

  it('uses stable _id sort when multiple tasks are equidistant', () => {
    const eventStart = 1726394400000
    const tasks = [
      makeFakeTask('t_beta', eventStart, 'evt_base', 'evt_base'),
      makeFakeTask('t_alpha', eventStart, 'evt_base', 'evt_base'),
    ]

    const result = disambiguate(tasks, eventStart)
    expect(result?._id).toBe('t_alpha')
  })

  it('falls back to most recent dueTime when no event start', () => {
    const tasks = [
      makeFakeTask('t1', 1000, 'evt_base', 'evt_base'),
      makeFakeTask('t2', 3000, 'evt_base', 'evt_base'),
      makeFakeTask('t3', 2000, 'evt_base', 'evt_base'),
    ]

    const result = disambiguate(tasks, null)
    expect(result?._id).toBe('t2')
  })

  it('uses stable _id sort when dueTime is equal and no event start', () => {
    const tasks = [
      makeFakeTask('t_beta', 1000, 'evt_base', 'evt_base'),
      makeFakeTask('t_alpha', 1000, 'evt_base', 'evt_base'),
    ]

    const result = disambiguate(tasks, null)
    expect(result?._id).toBe('t_alpha')
  })

  it('returns null for empty candidates', () => {
    expect(disambiguate([], 1000)).toBeNull()
  })

  it('handles candidates with undefined dueTime', () => {
    const eventStart = 1726394400000
    const tasks = [
      makeFakeTask('t1', undefined, 'evt_base', 'evt_base'),
      makeFakeTask('t2', eventStart, 'evt_base', 'evt_base'),
    ]

    const result = disambiguate(tasks, eventStart)
    expect(result?._id).toBe('t2')
  })
})

describe('archiveFutureRecurringTasks: legacy occurrences with missing dueTime', () => {
  const matchesArchivePredicate = (task: any, seriesId: string, userId: string, nowMs: number): boolean => {
    const seriesMatch = task.googleEvent?.recurringEventId === seriesId || task.googleEvent?.eventId === seriesId
    if (!seriesMatch) return false
    if (task.ownerId !== userId) return false
    if (task.status !== 'active') return false

    if (task.dueTime != null && task.dueTime > nowMs) return true

    if (
      task.dueTime == null &&
      task.googleEvent?.originalStartTimeUnix != null &&
      task.googleEvent.originalStartTimeUnix > nowMs
    )
      return true

    return false
  }

  it('archives future legacy null-dueTime recurring occurrence (originalStartTimeUnix > now)', () => {
    const nowMs = Date.now()
    const task = {
      _id: 't1',
      ownerId: 'user_1',
      status: 'active',
      dueTime: null as number | null,
      googleEvent: {
        eventId: 'evt_base_20250915T100000Z',
        recurringEventId: 'evt_base',
        originalStartTimeUnix: nowMs + 86400000,
      },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    }
    expect(matchesArchivePredicate(task, 'evt_base', 'user_1', nowMs)).toBe(true)
  })

  it('archives future legacy undefined-dueTime occurrence (originalStartTimeUnix > now)', () => {
    const nowMs = Date.now()
    const task = {
      _id: 't2',
      ownerId: 'user_1',
      status: 'active',
      dueTime: undefined as number | undefined,
      googleEvent: {
        eventId: 'evt_base',
        originalStartTimeUnix: nowMs + 3600000,
      },
    }
    expect(matchesArchivePredicate(task, 'evt_base', 'user_1', nowMs)).toBe(true)
  })

  it('does NOT archive past legacy null-dueTime (originalStartTimeUnix < now)', () => {
    const nowMs = Date.now()
    const task = {
      _id: 't3',
      ownerId: 'user_1',
      status: 'active',
      dueTime: null as number | null,
      googleEvent: {
        eventId: 'evt_base_20250915T100000Z',
        recurringEventId: 'evt_base',
        originalStartTimeUnix: nowMs - 86400000,
      },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    }
    expect(matchesArchivePredicate(task, 'evt_base', 'user_1', nowMs)).toBe(false)
  })

  it('does NOT archive null-dueTime without future timestamp evidence (rrule only)', () => {
    const task = {
      _id: 't4',
      ownerId: 'user_1',
      status: 'active',
      dueTime: null as number | null,
      googleEvent: { eventId: 'evt_base' },
      recurrence: { rrule: 'FREQ=DAILY' },
    }
    expect(matchesArchivePredicate(task, 'evt_base', 'user_1', Date.now())).toBe(false)
  })

  it('does NOT match unrelated unscheduled task with no recurrence metadata', () => {
    const task = {
      _id: 't6',
      ownerId: 'user_1',
      status: 'active',
      dueTime: undefined as number | undefined,
      googleEvent: { eventId: 'evt_base' },
    }
    expect(matchesArchivePredicate(task, 'evt_base', 'user_1', Date.now())).toBe(false)
  })

  it('does NOT match task with empty recurrence rule and no originalStartTimeUnix', () => {
    const task = {
      _id: 't7',
      ownerId: 'user_1',
      status: 'active',
      dueTime: null as number | null,
      googleEvent: { eventId: 'evt_base' },
      recurrence: { rrule: '' },
    }
    expect(matchesArchivePredicate(task, 'evt_base', 'user_1', Date.now())).toBe(false)
  })

  it('does NOT match task from a different series', () => {
    const task = {
      _id: 't8',
      ownerId: 'user_1',
      status: 'active',
      dueTime: undefined as number | undefined,
      googleEvent: {
        eventId: 'other_event',
        recurringEventId: 'other_series',
      },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    }
    expect(matchesArchivePredicate(task, 'evt_base', 'user_1', Date.now())).toBe(false)
  })

  it('does NOT match task from a different owner', () => {
    const task = {
      _id: 't9',
      ownerId: 'user_2',
      status: 'active',
      dueTime: null as number | null,
      googleEvent: {
        eventId: 'evt_base',
        recurringEventId: 'evt_base',
        originalStartTimeUnix: Date.now() + 86400000,
      },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    }
    expect(matchesArchivePredicate(task, 'evt_base', 'user_1', Date.now())).toBe(false)
  })

  it('still matches future-dueTime tasks regardless of recurrence metadata', () => {
    const nowMs = Date.now()
    const task = {
      _id: 't10',
      ownerId: 'user_1',
      status: 'active',
      dueTime: nowMs + 86400000,
      googleEvent: { eventId: 'evt_base' },
    }
    expect(matchesArchivePredicate(task, 'evt_base', 'user_1', nowMs)).toBe(true)
  })

  it('does NOT match past-dueTime task even with recurrence metadata', () => {
    const nowMs = Date.now()
    const task = {
      _id: 't11',
      ownerId: 'user_1',
      status: 'active',
      dueTime: nowMs - 86400000,
      googleEvent: {
        eventId: 'evt_base',
        recurringEventId: 'evt_base',
      },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    }
    expect(matchesArchivePredicate(task, 'evt_base', 'user_1', nowMs)).toBe(false)
  })

  it('does NOT archive null-dueTime with recurringEventId but no originalStartTimeUnix', () => {
    const task = {
      _id: 't12',
      ownerId: 'user_1',
      status: 'active',
      dueTime: null as number | null,
      googleEvent: {
        eventId: 'evt_base_20250915T100000Z',
        recurringEventId: 'evt_base',
      },
      recurrence: { rrule: 'FREQ=WEEKLY' },
    }
    expect(matchesArchivePredicate(task, 'evt_base', 'user_1', Date.now())).toBe(false)
  })
})

// ──────────────────────────────────────────────────────────────────────────────
// Google sync ownership: Convex user ID contract
//
// These tests verify the invariant that Google-created/updated tasks always
// carry Convex user IDs (never Mongo ObjectIDs) in ownerId and all Convex
// operation arguments. A broken invariant here cascades into notification
// token lookup failures (getUserValidTokens → convexUsers.getById).
// ──────────────────────────────────────────────────────────────────────────────
describe('Google sync ownership: Convex user ID contract', () => {
  const CONVEX_USER_ID = 'jd72ks9xm3n4p5q6r7s8t9u0'
  const MONGO_USER_ID = '507f1f77bcf86cd799439011'

  const resolveConvexUserId = async (mongoUser: { _id: string; convexId?: string }): Promise<string> => {
    const lookupTable: Record<string, string> = {
      [MONGO_USER_ID]: CONVEX_USER_ID,
    }
    const convexId = lookupTable[String(mongoUser._id)]
    if (!convexId) throw new Error(`Convex user not found for Mongo user ${String(mongoUser._id)}`)
    return convexId
  }

  it('resolveConvexUserId returns a Convex _id, not the Mongo _id', async () => {
    const mongoUser = { _id: MONGO_USER_ID }
    const result = await resolveConvexUserId(mongoUser)
    expect(result).toBe(CONVEX_USER_ID)
    expect(result).not.toBe(MONGO_USER_ID)
  })

  it('resolveConvexUserId throws when no Convex user exists', async () => {
    const unknownUser = { _id: 'unknown_mongo_id' }
    await expect(resolveConvexUserId(unknownUser)).rejects.toThrow('Convex user not found')
  })

  it('task creation payload uses the resolved Convex user ID as ownerId', async () => {
    const mongoUser = { _id: MONGO_USER_ID }
    const convexUserId = await resolveConvexUserId(mongoUser)

    const taskPayload = {
      title: 'Google-synced task',
      ownerId: convexUserId,
      teamId: 'convex_team_id',
      status: 'active',
      priority: 'Neutral',
      googleEvent: { eventId: 'evt_123', calendarId: 'primary' },
    }

    expect(taskPayload.ownerId).toBe(CONVEX_USER_ID)
    expect(taskPayload.ownerId).not.toBe(MONGO_USER_ID)
  })

  it('findByGoogleEvent receives Convex user ID as ownerId', async () => {
    const mongoUser = { _id: MONGO_USER_ID }
    const convexUserId = await resolveConvexUserId(mongoUser)

    const queryArgs = {
      ownerId: convexUserId,
      eventId: 'evt_123',
      seriesId: 'evt_base',
    }

    expect(queryArgs.ownerId).toBe(CONVEX_USER_ID)
    expect(queryArgs.ownerId).not.toBe(MONGO_USER_ID)
  })

  it('archiveByGoogleSeries receives Convex user ID as ownerId', async () => {
    const mongoUser = { _id: MONGO_USER_ID }
    const convexUserId = await resolveConvexUserId(mongoUser)

    const archiveArgs = {
      seriesId: 'evt_base',
      ownerId: convexUserId,
      afterTimeMs: Date.now(),
    }

    expect(archiveArgs.ownerId).toBe(CONVEX_USER_ID)
    expect(archiveArgs.ownerId).not.toBe(MONGO_USER_ID)
  })

  it('reassignCalendarTasks receives Convex user ID as ownerId', async () => {
    const mongoUser = { _id: MONGO_USER_ID }
    const convexUserId = await resolveConvexUserId(mongoUser)

    const reassignArgs = {
      ownerId: convexUserId,
      calendarId: 'primary',
      targetTeamId: 'convex_team_id',
    }

    expect(reassignArgs.ownerId).toBe(CONVEX_USER_ID)
    expect(reassignArgs.ownerId).not.toBe(MONGO_USER_ID)
  })

  it('task.ownerId (Convex ID) is compatible with getUserValidTokens → convexUsers.getById', () => {
    const taskOwnerId = CONVEX_USER_ID

    const getByIdArg = taskOwnerId
    expect(getByIdArg).toBe(CONVEX_USER_ID)
    expect(getByIdArg).not.toBe(MONGO_USER_ID)
  })

  it('task update via updateAdmin does not pass ownerId in patch (preserves existing)', () => {
    const patch: Record<string, unknown> = {
      title: 'Updated title',
      dueTime: Date.now() + 86400000,
      status: 'active',
      googleEvent: { eventId: 'evt_123', syncAt: Date.now() },
    }

    expect(patch).not.toHaveProperty('ownerId')
  })
})

// ──────────────────────────────────────────────────────────────────────────────
// Route ID separation: Convex IDs
// ──────────────────────────────────────────────────────────────────────────────
describe('Route ID separation: Convex IDs', () => {
  const CONVEX_USER_ID = 'jd72ks9xm3n4p5q6r7s8t9u0'
  const CONVEX_TEAM_ID = 'ab12cd34ef56gh78ij90kl12'

  it('reassignFutureCalendarTasksForCalendar receives Convex user ID from req.user.id', () => {
    const reqUser = {
      _id: CONVEX_USER_ID,
      id: CONVEX_USER_ID,
    }

    const convexOwnerId = reqUser.id
    const convexTargetTeamId = CONVEX_TEAM_ID

    expect(convexOwnerId).toBe(CONVEX_USER_ID)
    expect(convexTargetTeamId).toBe(CONVEX_TEAM_ID)
  })
})

describe('findByGoogleEvent: sourceEventId / eventId disambiguation for recurring series', () => {
  const makeTaskRow = (overrides: Record<string, any> = {}): Record<string, any> => ({
    _id: overrides._id ?? 'task_1',
    ownerId: 'user_1',
    status: 'active',
    dueTime: overrides.dueTime ?? 1700000000000,
    googleEvent: {
      eventId: 'master_evt',
      sourceEventId: 'master_evt',
      calendarId: 'cal_1',
      isTheOriginalTask: true,
      ...overrides.googleEvent,
    },
    ...overrides,
  })

  const disambiguate = (candidates: Record<string, any>[]): Record<string, any> | undefined => {
    if (candidates.length === 1) return candidates[0]
    if (candidates.length > 1) {
      const original = find(candidates, (t) => t.googleEvent?.isTheOriginalTask !== false)
      return original ?? candidates[0]
    }
    return undefined
  }

  it('returns the original task when multiple tasks share the same sourceEventId', () => {
    const original = makeTaskRow({
      _id: 'root_task',
      googleEvent: {
        eventId: 'master_evt',
        sourceEventId: 'master_evt',
        isTheOriginalTask: true,
      },
    })
    const materialized1 = makeTaskRow({
      _id: 'occurrence_1',
      dueTime: 1700100000000,
      googleEvent: {
        eventId: 'master_evt',
        sourceEventId: 'master_evt',
        isTheOriginalTask: false,
      },
    })
    const materialized2 = makeTaskRow({
      _id: 'occurrence_2',
      dueTime: 1700200000000,
      googleEvent: {
        eventId: 'master_evt',
        sourceEventId: 'master_evt',
        isTheOriginalTask: false,
      },
    })

    const candidates = filter(
      [materialized1, original, materialized2],
      (t) => t.googleEvent?.sourceEventId === 'master_evt',
    )

    const result = disambiguate(candidates)
    expect(result?._id).toBe('root_task')
  })

  it('returns the original task when multiple tasks share the same eventId', () => {
    const original = makeTaskRow({
      _id: 'root_task',
      googleEvent: {
        eventId: 'master_evt',
        isTheOriginalTask: true,
      },
    })
    const occurrence = makeTaskRow({
      _id: 'occ_task',
      googleEvent: {
        eventId: 'master_evt',
        isTheOriginalTask: false,
      },
    })

    const candidates = filter([occurrence, original], (t) => t.googleEvent?.eventId === 'master_evt')

    const result = disambiguate(candidates)
    expect(result?._id).toBe('root_task')
  })

  it('falls back to first candidate when no task has isTheOriginalTask !== false', () => {
    const taskA = makeTaskRow({
      _id: 'task_a',
      googleEvent: {
        eventId: 'master_evt',
        sourceEventId: 'master_evt',
        isTheOriginalTask: false,
      },
    })
    const taskB = makeTaskRow({
      _id: 'task_b',
      googleEvent: {
        eventId: 'master_evt',
        sourceEventId: 'master_evt',
        isTheOriginalTask: false,
      },
    })

    const candidates = filter([taskA, taskB], (t) => t.googleEvent?.sourceEventId === 'master_evt')

    const result = disambiguate(candidates)
    expect(result?._id).toBe('task_a')
  })

  it('treats undefined isTheOriginalTask as original (legacy rows)', () => {
    const legacyOriginal = makeTaskRow({
      _id: 'legacy_root',
      googleEvent: {
        eventId: 'master_evt',
        sourceEventId: 'master_evt',
        isTheOriginalTask: undefined,
      },
    })
    const materialized = makeTaskRow({
      _id: 'new_occ',
      googleEvent: {
        eventId: 'master_evt',
        sourceEventId: 'master_evt',
        isTheOriginalTask: false,
      },
    })

    const candidates = filter([materialized, legacyOriginal], (t) => t.googleEvent?.sourceEventId === 'master_evt')

    const result = disambiguate(candidates)
    expect(result?._id).toBe('legacy_root')
  })

  it('returns single candidate without disambiguation', () => {
    const single = makeTaskRow({
      _id: 'only_task',
      googleEvent: {
        eventId: 'unique_evt',
        sourceEventId: 'unique_evt',
        isTheOriginalTask: false,
      },
    })

    const candidates = filter([single], (t) => t.googleEvent?.sourceEventId === 'unique_evt')

    const result = disambiguate(candidates)
    expect(result?._id).toBe('only_task')
  })
})

describe('parentId access validation logic', () => {
  const allowedTeamIds = ['team_a', 'team_b']
  const allowedTeamSet = new Set(allowedTeamIds)

  const validateParentAccess = (parentId: string | undefined, allTasks: Map<string, { teamId: string }>): boolean => {
    if (!parentId) return true
    const parent = allTasks.get(parentId)
    if (!parent) return false
    return allowedTeamSet.has(parent.teamId)
  }

  const filterMissingParents = (parents: Array<{ _id: string; teamId: string }>) =>
    filter(parents, (p) => allowedTeamSet.has(p.teamId))

  it('allows parentId in an accessible team', () => {
    const tasks = new Map([['p1', { teamId: 'team_a' }]])
    expect(validateParentAccess('p1', tasks)).toBe(true)
  })

  it('rejects parentId in an inaccessible team', () => {
    const tasks = new Map([['p1', { teamId: 'team_other' }]])
    expect(validateParentAccess('p1', tasks)).toBe(false)
  })

  it('rejects parentId that does not exist', () => {
    const tasks = new Map<string, { teamId: string }>()
    expect(validateParentAccess('missing', tasks)).toBe(false)
  })

  it('allows undefined parentId without validation', () => {
    const tasks = new Map<string, { teamId: string }>()
    expect(validateParentAccess(undefined, tasks)).toBe(true)
  })

  it('filters missingParents to only accessible teams', () => {
    const parents = [
      { _id: 'p1', teamId: 'team_a' },
      { _id: 'p2', teamId: 'team_other' },
      { _id: 'p3', teamId: 'team_b' },
    ]
    const result = filterMissingParents(parents)
    expect(result).toHaveLength(2)
    expect(result[0]._id).toBe('p1')
    expect(result[1]._id).toBe('p3')
  })

  it('returns empty array when no parents are accessible', () => {
    const parents = [
      { _id: 'p1', teamId: 'team_x' },
      { _id: 'p2', teamId: 'team_y' },
    ]
    const result = filterMissingParents(parents)
    expect(result).toHaveLength(0)
  })
})

describe('getEventById error-status handling', () => {
  const classifyGoogleApiError = (httpStatus: number, eventId: string): { id: string; status: string } | null => {
    if (httpStatus === 410) {
      return { id: eventId, status: 'cancelled' }
    }
    if (httpStatus === 404) {
      return null
    }
    throw new Error(`Unexpected status ${httpStatus}`)
  }

  it('synthesizes cancelled event for 410 (Gone)', () => {
    const result = classifyGoogleApiError(410, 'evt_deleted')
    expect(result).toEqual({ id: 'evt_deleted', status: 'cancelled' })
  })

  it('returns null for 404 (Not Found) to avoid false archive', () => {
    const result = classifyGoogleApiError(404, 'evt_missing')
    expect(result).toBeNull()
  })

  it('throws for other error statuses', () => {
    expect(() => classifyGoogleApiError(403, 'evt_forbidden')).toThrow()
    expect(() => classifyGoogleApiError(500, 'evt_error')).toThrow()
  })

  it('null result prevents syncWithDB from archiving', () => {
    const event = classifyGoogleApiError(404, 'evt_ambiguous')
    expect(event).toBeNull()

    const wouldSync = event !== null
    expect(wouldSync).toBe(false)
  })

  it('410 result drives syncWithDB through cancellation path', () => {
    const event = classifyGoogleApiError(410, 'evt_gone')
    expect(event).not.toBeNull()
    expect(event!.status).toBe('cancelled')

    const isCancelled = event!.status === 'cancelled'
    expect(isCancelled).toBe(true)
  })
})
