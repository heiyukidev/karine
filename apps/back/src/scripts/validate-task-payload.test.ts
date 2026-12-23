import { describe, expect, it } from 'vitest'
import { omit } from 'lodash'
import { validateTaskPayload } from './validate-task-payload'

const validPayload = () => ({
  title: 'Buy milk',
  status: 'active',
  priority: 'Neutral',
  ownerId: 'user_abc',
  teamId: 'team_xyz',
})

describe('validateTaskPayload', () => {
  it('accepts a minimal valid payload', () => {
    expect(validateTaskPayload(validPayload())).toEqual({
      valid: true,
      reasons: [],
    })
  })

  it('accepts optional string/number/array fields', () => {
    const payload = {
      ...validPayload(),
      description: 'Whole milk',
      parentId: 'task_parent',
      tagIds: ['tag_1', 'tag_2'],
      dueTime: 1700000000000,
      endTime: 1700003600000,
      completedAt: 1700003600000,
    }
    expect(validateTaskPayload(payload).valid).toBe(true)
  })

  it('rejects missing required string fields', () => {
    const rest = omit(validPayload(), 'teamId')
    const result = validateTaskPayload(rest)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('missing or non-string required field "teamId"')
  })

  it('rejects non-object payload', () => {
    expect(validateTaskPayload(null)).toEqual({
      valid: false,
      reasons: ['payload is not an object'],
    })
  })

  it('rejects googleEvent without calendarId', () => {
    const payload = {
      ...validPayload(),
      googleEvent: { eventId: 'evt_1' },
    }
    const result = validateTaskPayload(payload)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('googleEvent missing required "calendarId"')
  })

  it('accepts valid googleEvent', () => {
    const payload = {
      ...validPayload(),
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1' },
    }
    expect(validateTaskPayload(payload).valid).toBe(true)
  })

  it('rejects recurrence without timezone', () => {
    const payload = {
      ...validPayload(),
      recurrence: { rrule: 'FREQ=DAILY', isActive: true },
    }
    const result = validateTaskPayload(payload)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('recurrence missing required "timezone"')
  })

  it('accepts valid recurrence', () => {
    const payload = {
      ...validPayload(),
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
    }
    expect(validateTaskPayload(payload).valid).toBe(true)
  })

  it('collects multiple reasons', () => {
    const result = validateTaskPayload({})
    expect(result.valid).toBe(false)
    expect(result.reasons.length).toBeGreaterThanOrEqual(5)
  })

  it('rejects non-number optional numeric fields', () => {
    const payload = { ...validPayload(), dueTime: 'not-a-number' }
    const result = validateTaskPayload(payload)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('non-number optional field "dueTime"')
  })

  it('rejects non-string-array tagIds', () => {
    const payload = { ...validPayload(), tagIds: [1, 2] }
    const result = validateTaskPayload(payload)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('non-string-array optional field "tagIds"')
  })

  it('accepts full googleEvent with all optional fields', () => {
    const payload = {
      ...validPayload(),
      googleEvent: {
        eventId: 'evt_1',
        calendarId: 'cal_1',
        calendarName: 'Work',
        syncAt: 170000,
        originalDueDate: 170000,
        originalRecurrency: ['RRULE:FREQ=DAILY'],
        originalSummary: 'Standup',
        isTheOriginalTask: true,
        recurringEventId: 'rev_1',
        originalStartTimeUnix: 170000,
        seriesId: 's_1',
        instanceStartTimeUnix: 170000,
        sourceEventId: 'src_1',
      },
    }
    expect(validateTaskPayload(payload).valid).toBe(true)
  })

  it('rejects googleEvent with non-string optional string field', () => {
    const payload = {
      ...validPayload(),
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1', calendarName: 123 },
    }
    const result = validateTaskPayload(payload)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('googleEvent non-string optional field "calendarName"')
  })

  it('rejects googleEvent with non-number optional number field', () => {
    const payload = {
      ...validPayload(),
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1', syncAt: 'bad' },
    }
    const result = validateTaskPayload(payload)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('googleEvent non-number optional field "syncAt"')
  })

  it('rejects googleEvent with non-boolean isTheOriginalTask', () => {
    const payload = {
      ...validPayload(),
      googleEvent: {
        eventId: 'evt_1',
        calendarId: 'cal_1',
        isTheOriginalTask: 'yes',
      },
    }
    const result = validateTaskPayload(payload)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('googleEvent non-boolean optional field "isTheOriginalTask"')
  })

  it('rejects googleEvent with non-string-array originalRecurrency', () => {
    const payload = {
      ...validPayload(),
      googleEvent: {
        eventId: 'evt_1',
        calendarId: 'cal_1',
        originalRecurrency: [1],
      },
    }
    const result = validateTaskPayload(payload)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('googleEvent non-string-array optional field "originalRecurrency"')
  })

  it('accepts full recurrence with all optional fields', () => {
    const payload = {
      ...validPayload(),
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        exceptionOccurrences: [170000],
        endAt: 170099,
        previousTaskId: 'task_prev',
        rootTaskId: 'task_root',
      },
    }
    expect(validateTaskPayload(payload).valid).toBe(true)
  })

  it('rejects recurrence with non-number endAt', () => {
    const payload = {
      ...validPayload(),
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        endAt: 'never',
      },
    }
    const result = validateTaskPayload(payload)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('recurrence non-number optional field "endAt"')
  })

  it('rejects recurrence with non-string previousTaskId', () => {
    const payload = {
      ...validPayload(),
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        previousTaskId: 42,
      },
    }
    const result = validateTaskPayload(payload)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('recurrence non-string optional field "previousTaskId"')
  })

  it('rejects recurrence with non-number-array exceptionOccurrences', () => {
    const payload = {
      ...validPayload(),
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        exceptionOccurrences: ['bad'],
      },
    }
    const result = validateTaskPayload(payload)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('recurrence non-number-array optional field "exceptionOccurrences"')
  })

  it('rejects recurrence with non-number-array exceptionOccurrences', () => {
    const payload = {
      ...validPayload(),
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        exceptionOccurrences: ['bad'],
      },
    }
    const result = validateTaskPayload(payload)
    expect(result.valid).toBe(false)
    expect(result.reasons).toContain('recurrence non-number-array optional field "exceptionOccurrences"')
  })
})
