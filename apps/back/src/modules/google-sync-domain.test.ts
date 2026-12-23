import { describe, expect, it } from 'vitest'
import { assign, get } from 'lodash'
import { DateTime } from 'luxon'
import { TaskStatus } from '@karine/types'
import {
  buildGoogleEventTaskCreate,
  buildGoogleEventTaskPatch,
  buildRecurrenceCanonical,
  extractRRule,
  getOriginalEventId,
  getTaskStatusFromEvent,
  googleSyncPreservedIsActive,
  googleSyncTaskStatus,
} from './google-sync-domain'

const googleRow = (overrides: Record<string, unknown> = {}) =>
  assign(
    {
      _id: 'task_1',
      status: 'active',
      priority: 'Neutral',
      ownerId: 'user_1',
      teamId: 'team_1',
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1' },
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
    },
    overrides,
  )

const patchInput = (overrides: Record<string, unknown> = {}) =>
  assign(
    {
      event: { id: 'evt_1', summary: 'Standup', status: 'confirmed' },
      correspondingTask: googleRow(),
      googleCalendar: { _id: 'cal_doc_1', googleAccountId: 'acct_1' },
      dueTime: 1_725_184_800_000,
      endTime: 1_725_188_400_000,
      rruleString: 'FREQ=DAILY' as string | null,
      proposedStatus: TaskStatus.active,
      canonicalRecurringId: null as string | null,
      canonicalOriginalStart: null as number | null,
      recurrenceCanonical: { sourceEventId: 'evt_1' },
      syncAt: 1_725_000_000_000,
      eventStartUnix: 1_725_184_800_000 as number | undefined,
    },
    overrides,
  )

const createInput = (overrides: Record<string, unknown> = {}) =>
  assign(
    {
      event: {
        id: 'evt_1',
        summary: 'Standup',
        status: 'confirmed',
        recurrence: ['RRULE:FREQ=DAILY'],
        start: { timeZone: 'America/New_York' },
      },
      googleCalendar: {
        _id: 'cal_doc_1',
        googleAccountId: 'acct_1',
        calendarId: 'cal_1',
        calendarName: 'Primary',
      },
      ownerId: 'user_1',
      teamId: 'team_1',
      dueTime: 1_725_184_800_000,
      endTime: 1_725_188_400_000,
      rruleString: 'FREQ=DAILY' as string | null,
      taskStatus: TaskStatus.active,
      canonicalRecurringId: null as string | null,
      canonicalOriginalStart: null as number | null,
      recurrenceCanonical: { sourceEventId: 'evt_1', seriesId: 'evt_1', instanceStartTimeUnix: 1_725_184_800_000 },
      syncAt: 1_725_000_000_000,
      eventStartUnix: 1_725_184_800_000 as number | undefined,
      now: 1_700_000_000_000,
    },
    overrides,
  )

describe('googleSyncPreservedIsActive', () => {
  it('keeps Recurrence on for a Google Series that is not Paused', () => {
    expect(googleSyncPreservedIsActive(googleRow())).toBe(true)
  })

  it('preserves Pause on a Google Series (google-off)', () => {
    expect(
      googleSyncPreservedIsActive(
        googleRow({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
        }),
      ),
    ).toBe(false)
  })

  it('treats omitted Recurrence isActive as Recurrence on', () => {
    expect(
      googleSyncPreservedIsActive(
        googleRow({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC' },
        }),
      ),
    ).toBe(true)
  })

  it('keeps Recurrence on when attaching an RRULE for the first time', () => {
    expect(googleSyncPreservedIsActive(googleRow({ recurrence: undefined }))).toBe(true)
  })

  it('preserves Pause when the blob is Karine-paused (no Google identity)', () => {
    expect(
      googleSyncPreservedIsActive(
        googleRow({
          googleEvent: undefined,
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
        }),
      ),
    ).toBe(false)
  })
})

describe('googleSyncTaskStatus', () => {
  it('parses a completed Convex status into TaskStatus', () => {
    expect(googleSyncTaskStatus(googleRow({ status: 'completed' }))).toBe(TaskStatus.completed)
  })

  it('parses archived and deleted Convex statuses', () => {
    expect(googleSyncTaskStatus(googleRow({ status: 'archived' }))).toBe(TaskStatus.archived)
    expect(googleSyncTaskStatus(googleRow({ status: 'deleted' }))).toBe(TaskStatus.deleted)
  })

  it('falls unknown Convex status strings back to active', () => {
    expect(googleSyncTaskStatus(googleRow({ status: 'done' }))).toBe(TaskStatus.active)
  })
})

describe('getOriginalEventId', () => {
  it('re-exports Google Event identity from the mapping interface', () => {
    expect(getOriginalEventId('abc123_20250912T190000Z')).toBe('abc123')
  })
})

describe('extractRRule', () => {
  it('returns null for missing or empty recurrence', () => {
    expect(extractRRule(undefined)).toBeNull()
    expect(extractRRule(null)).toBeNull()
    expect(extractRRule([])).toBeNull()
  })

  it('strips an RRULE: prefix', () => {
    expect(extractRRule(['RRULE:FREQ=DAILY'])).toBe('FREQ=DAILY')
  })

  it('strips a lowercase rrule: prefix', () => {
    expect(extractRRule(['rrule:FREQ=WEEKLY;BYDAY=MO'])).toBe('FREQ=WEEKLY;BYDAY=MO')
  })

  it('picks the RRULE entry out of a mixed recurrence array', () => {
    expect(extractRRule(['EXDATE:20250912', 'RRULE:FREQ=WEEKLY', 'RDATE:20250919'])).toBe('FREQ=WEEKLY')
  })

  it('falls back to the first entry when no RRULE prefix is present', () => {
    expect(extractRRule(['FREQ=DAILY;INTERVAL=2'])).toBe('FREQ=DAILY;INTERVAL=2')
  })
})

describe('buildRecurrenceCanonical', () => {
  it('uses recurringEventId as seriesId and converts originalStartTime', () => {
    const originalStartTime = { dateTime: '2025-09-15T10:00:00Z' }
    expect(
      buildRecurrenceCanonical({
        id: 'evt_base_20250915T100000Z',
        recurringEventId: 'evt_base',
        originalStartTime,
      }),
    ).toEqual({
      seriesId: 'evt_base',
      instanceStartTimeUnix: DateTime.fromISO('2025-09-15T10:00:00Z').toMillis(),
      sourceEventId: 'evt_base_20250915T100000Z',
    })
  })

  it('falls back to getOriginalEventId when the Event id has an instance suffix and no recurringEventId', () => {
    expect(buildRecurrenceCanonical({ id: 'abc123_20250912T190000Z' })).toEqual({
      seriesId: 'abc123',
      instanceStartTimeUnix: undefined,
      sourceEventId: 'abc123_20250912T190000Z',
    })
  })

  it('leaves seriesId unset for a non-recurring Event without an underscore id', () => {
    expect(buildRecurrenceCanonical({ id: 'simpleId' })).toEqual({
      seriesId: undefined,
      instanceStartTimeUnix: undefined,
      sourceEventId: 'simpleId',
    })
  })

  it('converts all-day originalStartTime (date only)', () => {
    const originalStartTime = { date: '2025-09-15' }
    const canonical = buildRecurrenceCanonical({
      id: 'evt_allday_20250915',
      recurringEventId: 'evt_allday',
      originalStartTime,
    })
    expect(canonical.seriesId).toBe('evt_allday')
    expect(canonical.instanceStartTimeUnix).toBe(DateTime.fromISO('2025-09-15').toMillis())
  })
})

describe('getTaskStatusFromEvent', () => {
  const now = 1_725_000_000_000
  const futureDue = now + 60_000
  const pastDue = now - 60_000
  const emails = ['me@karine.invalid']

  it('archives a cancelled Event even when due is in the future', () => {
    expect(getTaskStatusFromEvent(futureDue, { status: 'cancelled' }, emails, now)).toBe(TaskStatus.archived)
  })

  it('completes a past-due Event', () => {
    expect(getTaskStatusFromEvent(pastDue, { status: 'confirmed' }, emails, now)).toBe(TaskStatus.completed)
  })

  it('archives when the matching attendee declined', () => {
    expect(
      getTaskStatusFromEvent(
        futureDue,
        {
          status: 'confirmed',
          attendees: [{ email: 'me@karine.invalid', responseStatus: 'declined' }],
        },
        emails,
        now,
      ),
    ).toBe(TaskStatus.archived)
  })

  it('stays active when the matching attendee accepted', () => {
    expect(
      getTaskStatusFromEvent(
        futureDue,
        {
          status: 'confirmed',
          attendees: [{ email: 'me@karine.invalid', responseStatus: 'accepted' }],
        },
        emails,
        now,
      ),
    ).toBe(TaskStatus.active)
  })

  it('stays active when the user is not on the attendee list', () => {
    expect(
      getTaskStatusFromEvent(
        futureDue,
        {
          status: 'confirmed',
          attendees: [{ email: 'other@example.com', responseStatus: 'declined' }],
        },
        emails,
        now,
      ),
    ).toBe(TaskStatus.active)
  })

  it('lets past-due win over attendee declined', () => {
    expect(
      getTaskStatusFromEvent(
        pastDue,
        {
          status: 'confirmed',
          attendees: [{ email: 'me@karine.invalid', responseStatus: 'declined' }],
        },
        emails,
        now,
      ),
    ).toBe(TaskStatus.completed)
  })

  it('lets cancelled win over past-due', () => {
    expect(getTaskStatusFromEvent(pastDue, { status: 'cancelled' }, emails, now)).toBe(TaskStatus.archived)
  })

  it('stays active with no due time and no attendees', () => {
    expect(getTaskStatusFromEvent(null, { status: 'confirmed' }, emails, now)).toBe(TaskStatus.active)
  })
})

describe('buildGoogleEventTaskPatch', () => {
  it('copies title, due, and end onto the Task patch', () => {
    const { patch } = buildGoogleEventTaskPatch(patchInput())
    expect(patch.title).toBe('Standup')
    expect(patch.dueTime).toBe(1_725_184_800_000)
    expect(patch.endTime).toBe(1_725_188_400_000)
  })

  it('keeps Recurrence on via googleSyncPreservedIsActive when the Series is not Paused', () => {
    const { patch } = buildGoogleEventTaskPatch(patchInput())
    expect(get(patch, 'recurrence.isActive')).toBe(true)
    expect(get(patch, 'recurrence.rrule')).toBe('FREQ=DAILY')
  })

  it('preserves Pause on Recurrence isActive for a google-off Series', () => {
    const { patch } = buildGoogleEventTaskPatch(
      patchInput({
        correspondingTask: googleRow({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
        }),
      }),
    )
    expect(get(patch, 'recurrence.isActive')).toBe(false)
  })

  it('keeps the existing Recurrence blob when the Event has no RRULE', () => {
    const existing = { rrule: 'FREQ=WEEKLY', timezone: 'America/New_York', isActive: true }
    const { patch } = buildGoogleEventTaskPatch(
      patchInput({
        rruleString: null,
        correspondingTask: googleRow({ recurrence: existing }),
      }),
    )
    expect(patch.recurrence).toBe(existing)
  })

  it('preserves Exception Occurrences when rewriting Recurrence from an RRULE', () => {
    const { patch } = buildGoogleEventTaskPatch(
      patchInput({
        correspondingTask: googleRow({
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            exceptionOccurrences: [1_700_000_000_000],
          },
        }),
      }),
    )
    expect(get(patch, 'recurrence.exceptionOccurrences')).toEqual([1_700_000_000_000])
  })

  it('signals cancelled-series archive for a cancelled series master', () => {
    const { archiveCancelledSeries } = buildGoogleEventTaskPatch(
      patchInput({
        event: { id: 'evt_1', summary: 'Standup', status: 'cancelled', recurrence: ['RRULE:FREQ=WEEKLY'] },
      }),
    )
    expect(archiveCancelledSeries).toBe(true)
  })

  it('does not signal cancelled-series archive for a cancelled instance', () => {
    const { archiveCancelledSeries } = buildGoogleEventTaskPatch(
      patchInput({
        event: { id: 'evt_1_20250912T190000Z', summary: 'Standup', status: 'cancelled', recurringEventId: 'evt_1' },
      }),
    )
    expect(archiveCancelledSeries).toBe(false)
  })

  it('merges googleEvent identity: calendar ids, syncAt, and sourceEventId', () => {
    const { patch } = buildGoogleEventTaskPatch(patchInput())
    expect(get(patch, 'googleEvent.eventId')).toBe('evt_1')
    expect(get(patch, 'googleEvent.calendarId')).toBe('cal_1')
    expect(get(patch, 'googleEvent.googleCalendarId')).toBe('cal_doc_1')
    expect(get(patch, 'googleEvent.googleAccountId')).toBe('acct_1')
    expect(get(patch, 'googleEvent.syncAt')).toBe(1_725_000_000_000)
    expect(get(patch, 'googleEvent.sourceEventId')).toBe('evt_1')
    expect(get(patch, 'googleEvent.isTheOriginalTask')).toBe(true)
  })

  it('preserves existing originalDueDate rather than overwriting from the Event start', () => {
    const { patch } = buildGoogleEventTaskPatch(
      patchInput({
        correspondingTask: googleRow({
          googleEvent: { eventId: 'evt_1', calendarId: 'cal_1', originalDueDate: 1_700_000_000_000 },
        }),
        eventStartUnix: 1_725_184_800_000,
      }),
    )
    expect(get(patch, 'googleEvent.originalDueDate')).toBe(1_700_000_000_000)
  })

  it('keeps completed status when due shifts by 1 hour or less', () => {
    const originalDueDate = 1_725_184_800_000
    const { patch } = buildGoogleEventTaskPatch(
      patchInput({
        correspondingTask: googleRow({
          status: 'completed',
          googleEvent: { eventId: 'evt_1', calendarId: 'cal_1', originalDueDate },
        }),
        dueTime: originalDueDate + 60 * 60 * 1000,
        proposedStatus: TaskStatus.active,
      }),
    )
    expect(patch.status).toBe(TaskStatus.completed)
  })

  it('reactivates a completed Task when due shifts by more than 1 hour', () => {
    const originalDueDate = 1_725_184_800_000
    const { patch } = buildGoogleEventTaskPatch(
      patchInput({
        correspondingTask: googleRow({
          status: 'completed',
          googleEvent: { eventId: 'evt_1', calendarId: 'cal_1', originalDueDate },
        }),
        dueTime: originalDueDate + 60 * 60 * 1000 + 1,
        proposedStatus: TaskStatus.active,
      }),
    )
    expect(patch.status).toBe(TaskStatus.active)
  })
})

describe('buildGoogleEventTaskCreate', () => {
  it('builds title, googleEvent blob, Recurrence isActive, and skips cancelled series', () => {
    const created = buildGoogleEventTaskCreate(createInput())
    expect(created.skip).toBe(false)
    expect(created.archiveCancelledSeries).toBe(false)
    expect(created.payload.title).toBe('Standup')
    expect(get(created, 'payload.googleEvent.eventId')).toBe('evt_1')
    expect(get(created, 'payload.googleEvent.calendarId')).toBe('cal_1')
    expect(get(created, 'payload.googleEvent.calendarName')).toBe('Primary')
    expect(get(created, 'payload.googleEvent.googleCalendarId')).toBe('cal_doc_1')
    expect(get(created, 'payload.googleEvent.googleAccountId')).toBe('acct_1')
    expect(get(created, 'payload.googleEvent.syncAt')).toBe(1_725_000_000_000)
    expect(get(created, 'payload.googleEvent.originalDueDate')).toBe(1_725_184_800_000)
    expect(get(created, 'payload.googleEvent.originalRecurrency')).toEqual(['RRULE:FREQ=DAILY'])
    expect(get(created, 'payload.googleEvent.originalSummary')).toBe('Standup')
    expect(get(created, 'payload.googleEvent.isTheOriginalTask')).toBe(true)
    expect(get(created, 'payload.googleEvent.seriesId')).toBe('evt_1')
    expect(get(created, 'payload.googleEvent.instanceStartTimeUnix')).toBe(1_725_184_800_000)
    expect(get(created, 'payload.googleEvent.sourceEventId')).toBe('evt_1')
    expect(get(created, 'payload.recurrence.isActive')).toBe(true)
    expect(get(created, 'payload.recurrence.rrule')).toBe('FREQ=DAILY')
    expect(get(created, 'payload.recurrence.timezone')).toBe('America/New_York')

    const cancelled = buildGoogleEventTaskCreate(
      createInput({
        event: { id: 'evt_1', summary: 'Standup', status: 'cancelled', recurrence: ['RRULE:FREQ=WEEKLY'] },
        taskStatus: TaskStatus.archived,
        rruleString: 'FREQ=WEEKLY',
        dueTime: 1_600_000_000_000,
      }),
    )
    expect(cancelled.archiveCancelledSeries).toBe(true)
    expect(cancelled.skip).toBe(true)
  })
})
