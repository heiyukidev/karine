import { describe, expect, it } from 'vitest'
import { ExternalTaskSourceKind, Priority, TaskStatus } from '@karine/types'
import {
  fromConvexTask,
  fromConvexTaskClient,
  recurrenceFromPersistence,
  trackingFromPersistence,
} from '../convex-adapter'

describe('fromConvexTask', () => {
  it('maps Convex identity, timestamps, and closed enums onto domain Task', () => {
    const task = fromConvexTask({
      _id: 'task_1',
      _creationTime: 1_700_000_000_000,
      title: 'Buy milk',
      description: '2%',
      status: 'completed',
      priority: 'High',
      ownerId: 'user_1',
      teamId: 'team_1',
      parentId: 'task_parent',
      tagIds: ['tag_1'],
      dueTime: 1_704_067_200_000,
      endTime: 1_704_070_800_000,
      originalOccurrenceDueTime: 1_704_067_200_000,
      completedAt: 1_704_080_000_000,
      isTemplate: true,
      imageStorageId: 'storage_1',
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1' },
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
      tracking: { trackingIntervals: [{ startAt: 1_700_000_000_000 }] },
    })

    expect(task.id).toBe('task_1')
    expect(task.createdAt).toBe(1_700_000_000_000)
    expect(task.status).toBe(TaskStatus.completed)
    expect(task.priority).toBe(Priority.High)
    expect(task).not.toHaveProperty('isTemplate')
    expect(task.title).toBe('Buy milk')
    expect(task.teamId).toBe('team_1')
    expect(task.ownerId).toBe('user_1')
    expect(task.description).toBe('2%')
    expect(task.parentId).toBe('task_parent')
    expect(task.tagIds).toEqual(['tag_1'])
    expect(task.dueTime).toBe(1_704_067_200_000)
    expect(task.endTime).toBe(1_704_070_800_000)
    expect(task.originalOccurrenceDueTime).toBe(1_704_067_200_000)
    expect(task.completedAt).toBe(1_704_080_000_000)
    expect(task.imageStorageId).toBe('storage_1')
    expect(task.externalSource).toEqual({ kind: ExternalTaskSourceKind.GoogleEvent })
    expect(task).not.toHaveProperty('googleEvent')
    expect(task.recurrence).toEqual({ rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true })
    expect(task.tracking).toEqual({
      trackingIntervals: [{ startAt: 1_700_000_000_000 }],
    })
    expect(task.tracking).not.toHaveProperty('trackingStartAt')
    expect(task).not.toHaveProperty('habit')
    expect(task).not.toHaveProperty('_id')
    expect(task).not.toHaveProperty('_creationTime')
  })

  it('parses unknown status and priority without copying isTemplate onto Task', () => {
    const task = fromConvexTask({
      _id: 'task_2',
      title: 'Unknown enums',
      status: 'done',
      ownerId: 'user_1',
      teamId: 'team_1',
      priority: 'urgent',
    })

    expect(task.status).toBe(TaskStatus.active)
    expect(task.priority).toBe(Priority.Neutral)
    expect(task).not.toHaveProperty('isTemplate')
  })

  it('maps Convex tracking Intervals onto Task tracking', () => {
    const task = fromConvexTask({
      _id: 'task_3',
      title: 'Interval series',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      tracking: { trackingIntervals: [{ startAt: 1_700_000_000_000 }] },
    })

    expect(task.tracking).toEqual({
      trackingIntervals: [{ startAt: 1_700_000_000_000 }],
    })
    expect(task.tracking).not.toHaveProperty('trackingStartAt')
  })

  it('does not invent tracking from leftover nest habit', () => {
    const task = fromConvexTask({
      _id: 'task_3b',
      title: 'No leftover habit read',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      tracking: {
        trackingIntervals: [{ startAt: 1_700_000_000_000, endAt: 1_800_000_000_000 }],
      },
    })

    expect(task.tracking).toEqual({
      trackingIntervals: [{ startAt: 1_700_000_000_000, endAt: 1_800_000_000_000 }],
    })
    expect(task.tracking).not.toHaveProperty('trackingStartAt')
  })

  it('maps top-level Convex tracking', () => {
    const task = fromConvexTask({
      _id: 'task_tracking',
      title: 'Target tracking',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      tracking: { trackingIntervals: [{ startAt: 1_700_000_000_000, endAt: 1_800_000_000_000 }] },
    })

    expect(task.tracking).toEqual({
      trackingIntervals: [{ startAt: 1_700_000_000_000, endAt: 1_800_000_000_000 }],
    })
    expect(task).not.toHaveProperty('habit')
  })

  it('reads tracking only and ignores leftover nest habit', () => {
    const task = fromConvexTask({
      _id: 'task_both',
      title: 'Both nests',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      tracking: { trackingIntervals: [{ startAt: 1_700_000_000_000 }] },
    })

    expect(task.tracking).toEqual({
      trackingIntervals: [{ startAt: 1_700_000_000_000 }],
    })
  })

  it('omits tracking when Convex tracking has no Tracking Intervals', () => {
    const task = fromConvexTask({
      _id: 'task_4',
      title: 'No tracking',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
    })

    expect(task.tracking).toBeUndefined()
  })

  it('keeps tracking when remapping a Task that already has tracking', () => {
    const task = fromConvexTask({
      _id: 'task_remap',
      title: 'Already mapped tracking',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      tracking: { trackingIntervals: [{ startAt: 1_700_000_000_000 }] },
    })
    const remapped = fromConvexTask(task)

    expect(remapped.tracking).toEqual({
      trackingIntervals: [{ startAt: 1_700_000_000_000 }],
    })
    expect(remapped).not.toHaveProperty('habit')
  })

  it('maps domain id and createdAt when Convex identity fields are absent', () => {
    const task = fromConvexTask({
      id: 'task_6',
      createdAt: 99,
      title: 'Already mapped',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
    })

    expect(task.id).toBe('task_6')
    expect(task.createdAt).toBe(99)
  })

  it('strips Recurrence frequency chrome from domain Task', () => {
    const task = fromConvexTask({
      _id: 'task_5',
      title: 'Daily',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        frequency: 'daily',
        exceptionDates: [1_700_000_000_000],
      },
    })

    expect(task.recurrence).toMatchObject({ rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true })
    expect(task.recurrence).not.toHaveProperty('frequency')
    expect(task.recurrence).not.toHaveProperty('exceptionDates')
  })

  it('normalizes Recurrence Exception Occurrences after stripping leftover exceptionDates', () => {
    const task = fromConvexTask({
      _id: 'task_exc',
      title: 'Daily',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        frequency: 'daily',
        exceptionDates: [1_700_000_000_000],
        exceptionOccurrences: [3000, Number.NaN, 1000, 1000, 2000],
      },
    })

    expect(task.recurrence).toEqual({
      rrule: 'FREQ=DAILY',
      timezone: 'UTC',
      isActive: true,
      exceptionOccurrences: [1000, 2000, 3000],
    })
    expect(task.recurrence).not.toHaveProperty('exceptionDates')
    expect(task.recurrence).not.toHaveProperty('frequency')
  })

  it('maps persistence googleEvent.eventId onto a Google Event External Task Source', () => {
    const linked = fromConvexTask({
      _id: 'task_ge',
      title: 'Standup',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1', calendarName: 'Work' },
    })
    const unlinked = fromConvexTask({
      _id: 'task_plain',
      title: 'Plain',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
    })
    const emptyEventId = fromConvexTask({
      _id: 'task_empty',
      title: 'Empty event',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      googleEvent: { eventId: '', calendarId: 'cal_1' },
    })

    expect(linked.externalSource).toEqual({ kind: ExternalTaskSourceKind.GoogleEvent })
    expect(linked).not.toHaveProperty('googleEvent')
    expect(unlinked.externalSource).toBeUndefined()
    expect(emptyEventId.externalSource).toBeUndefined()
  })

  it('keeps an already-mapped External Task Source when the persistence blob is absent', () => {
    const task = fromConvexTask({
      id: 'task_mapped',
      title: 'Already mapped',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
    })

    expect(task.externalSource).toEqual({ kind: ExternalTaskSourceKind.GoogleEvent })
  })
})

describe('fromConvexTaskClient', () => {
  it('projects calendarName from the googleEvent blob without putting googleEvent on Task', () => {
    const mapped = fromConvexTaskClient({
      _id: 'task_cal',
      title: 'Standup',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1', calendarName: 'Work' },
    })

    expect(mapped.calendarName).toBe('Work')
    expect(mapped).not.toHaveProperty('googleEvent')
    expect(mapped.externalSource).toEqual({ kind: ExternalTaskSourceKind.GoogleEvent })
    expect(fromConvexTask(mapped)).not.toHaveProperty('calendarName')
  })

  it('keeps a top-level calendarName when remapping an already-projected client task', () => {
    const first = fromConvexTaskClient({
      _id: 'task_cal',
      title: 'Standup',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1', calendarName: 'Work' },
    })
    const remapped = fromConvexTaskClient(first)

    expect(remapped.calendarName).toBe('Work')
    expect(remapped).not.toHaveProperty('googleEvent')
  })

  it('omits calendarName when the blob has none', () => {
    const mapped = fromConvexTaskClient({
      _id: 'task_plain',
      title: 'Plain',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
    })

    expect(mapped).not.toHaveProperty('calendarName')
  })
})

describe('recurrenceFromPersistence', () => {
  it('strips leftover exceptionDates and frequency chrome', () => {
    const recurrence = recurrenceFromPersistence({
      rrule: 'FREQ=DAILY',
      timezone: 'UTC',
      isActive: true,
      frequency: 'daily',
      exceptionDates: [1_700_000_000_000],
      exceptionOccurrences: [3000, Number.NaN, 1000, 1000, 2000],
    })

    expect(recurrence).toEqual({
      rrule: 'FREQ=DAILY',
      timezone: 'UTC',
      isActive: true,
      exceptionOccurrences: [1000, 2000, 3000],
    })
    expect(recurrence).not.toHaveProperty('exceptionDates')
    expect(recurrence).not.toHaveProperty('frequency')
  })

  it('returns undefined for missing persistence', () => {
    expect(recurrenceFromPersistence(undefined)).toBeUndefined()
    expect(recurrenceFromPersistence(null)).toBeUndefined()
  })
})

describe('trackingFromPersistence', () => {
  it('passes through Tracking Intervals', () => {
    const tracking = trackingFromPersistence({ trackingIntervals: [{ startAt: 1700 }] })
    expect(tracking).toEqual({ trackingIntervals: [{ startAt: 1700 }] })
  })

  it('returns undefined when persistence has no Tracking Intervals or Tracking Start', () => {
    expect(trackingFromPersistence(undefined)).toBeUndefined()
    expect(trackingFromPersistence(null)).toBeUndefined()
    expect(trackingFromPersistence({})).toBeUndefined()
  })

  it('maps leftover Tracking Start to one open interval', () => {
    expect(trackingFromPersistence({ trackingStartAt: 1000 })).toEqual({
      trackingIntervals: [{ startAt: 1000 }],
    })
  })
})
