import { assign, get } from 'lodash'
import { describe, expect, it } from 'vitest'
import { ExternalTaskSourceKind, Priority, TaskStatus, TagStatus } from '@karine/types'
import { tagFromConvexRow, taskFromConvexRow, wrapOpenedTaskLoad } from './fromConvexRow'

const SERIES_ID = 'task_series_1'
const SERIES_DUE = 1_704_067_200_000
const SERIES_END = 1_704_070_800_000
const OCCURRENCE_DUE = 1_704_672_000_000
const FORM_END = 1_704_675_600_000
const OPENED_OCCURRENCE_ID = 'task_series_1::1704672000000'
const PUBLIC_TOKEN = 'tok_public_1'

const convexSeriesRow = () =>
  assign(
    {},
    {
      _id: SERIES_ID,
      _creationTime: 1_700_000_000_000,
      title: 'Standup',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      dueTime: SERIES_DUE,
      endTime: SERIES_END,
      isPublic: true,
      publicToken: PUBLIC_TOKEN,
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        frequency: 'daily',
        exceptionDates: [],
        exceptionOccurrences: [],
      },
    },
  )

describe('taskFromConvexRow', () => {
  it('maps Convex _id, _creationTime, and string enums onto TaskView', () => {
    const task = taskFromConvexRow({
      _id: 'task_1',
      _creationTime: 1_700_000_000_000,
      title: 'Buy milk',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      priority: 'High',
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1', calendarName: 'Work' },
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        frequency: 'daily',
        exceptionOccurrences: [1_700_000_000_000],
      },
      tracking: { trackingIntervals: [{ startAt: 1_700_000_000_000 }] },
    })

    expect(task.id).toBe('task_1')
    expect(task._id).toBe('task_1')
    expect(task.createdAt).toBe(1_700_000_000_000)
    expect(task.status).toBe(TaskStatus.active)
    expect(task.priority).toBe(Priority.High)
    expect(task.externalSource).toEqual({ kind: ExternalTaskSourceKind.GoogleEvent })
    expect(task.calendarName).toBe('Work')
    expect(task).not.toHaveProperty('googleEvent')
    expect(task.recurrence).toMatchObject({
      rrule: 'FREQ=DAILY',
      frequency: 'daily',
      isActive: true,
      exceptionOccurrences: [1_700_000_000_000],
    })
    expect(task.recurrence).not.toHaveProperty('exceptionDates')
    expect(task.tracking).toEqual({
      trackingIntervals: [{ startAt: 1_700_000_000_000 }],
    })
    expect(task.tracking).not.toHaveProperty('trackingStartAt')
    expect(task).not.toHaveProperty('habit')

    const remapped = taskFromConvexRow(task)
    expect(remapped.externalSource).toEqual({ kind: ExternalTaskSourceKind.GoogleEvent })
    expect(remapped.calendarName).toBe('Work')
    expect(remapped.tracking).toEqual({
      trackingIntervals: [{ startAt: 1_700_000_000_000 }],
    })
    expect(remapped).not.toHaveProperty('habit')
  })

  it('parses unknown status and priority instead of widening the type', () => {
    const task = taskFromConvexRow({
      _id: 'task_2',
      title: 'Unknown enums',
      status: 'nope',
      ownerId: 'user_1',
      teamId: 'team_1',
      priority: 'Urgent',
      isTemplate: true,
    })

    expect(task.status).toBe(TaskStatus.active)
    expect(task.priority).toBe(Priority.Neutral)
    expect(task).not.toHaveProperty('isTemplate')
  })

  it('is idempotent when the row is already a TaskView', () => {
    const first = taskFromConvexRow({
      _id: 'task_3',
      _creationTime: 42,
      title: 'Again',
      status: 'completed',
      ownerId: 'user_1',
      teamId: 'team_1',
      priority: 'Low',
    })
    const second = taskFromConvexRow(first)

    expect(second.id).toBe('task_3')
    expect(second._id).toBe('task_3')
    expect(second.status).toBe(TaskStatus.completed)
    expect(second.priority).toBe(Priority.Low)
    expect(second.createdAt).toBe(42)
  })
})

describe('wrapOpenedTaskLoad', () => {
  it('keeps Slot overlay on formRow and leftover chrome on the persisted series head', () => {
    const raw = convexSeriesRow()

    const { formRow, seriesHead } = wrapOpenedTaskLoad(raw, OPENED_OCCURRENCE_ID)

    expect(get(formRow, 'dueTime')).toBe(OCCURRENCE_DUE)
    expect(get(formRow, '_id')).toBe(OPENED_OCCURRENCE_ID)
    expect(get(formRow, 'id')).toBe(OPENED_OCCURRENCE_ID)
    expect(get(formRow, 'endTime')).toBe(FORM_END)
    expect(get(formRow, 'originalOccurrenceDueTime')).toBe(OCCURRENCE_DUE)
    expect(get(formRow, 'publicToken')).toBe(PUBLIC_TOKEN)
    expect(get(formRow, 'isPublic')).toBe(true)
    expect(get(formRow, ['recurrence', 'frequency'])).toBe('daily')

    expect(get(seriesHead, 'dueTime')).toBe(SERIES_DUE)
    expect(get(seriesHead, '_id')).toBe(SERIES_ID)
    expect(get(seriesHead, 'id')).toBe(SERIES_ID)
    expect(get(seriesHead, 'endTime')).toBe(SERIES_END)
    expect(get(seriesHead, 'publicToken')).toBe(PUBLIC_TOKEN)
    expect(get(seriesHead, 'isPublic')).toBe(true)
    expect(get(seriesHead, ['recurrence', 'frequency'])).toBe('daily')
    expect(get(seriesHead, 'originalOccurrenceDueTime')).toBeUndefined()
  })
})

describe('tagFromConvexRow', () => {
  it('maps Convex _id onto both id and _id and parses status', () => {
    const tag = tagFromConvexRow({
      _id: 'tag_1',
      _creationTime: 99,
      title: 'Work',
      color: '#fff',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
    })

    expect(tag.id).toBe('tag_1')
    expect(tag._id).toBe('tag_1')
    expect(tag.createdAt).toBe(99)
    expect(tag.status).toBe(TagStatus.active)
  })
})
