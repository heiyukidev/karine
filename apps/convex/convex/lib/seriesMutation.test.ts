import { describe, expect, it } from 'vitest'
import { find, get, omit, pick } from 'lodash'
import { createMultiTableMockCtx } from '../tasks.interactions.fixture.test'
import * as seriesMutation from './seriesMutation'
import {
  applyOccurrenceSlotWrite,
  archiveSeries,
  attachTrackingOnCreate,
  deleteSeries,
  detach,
  findUncompleteRow,
  split,
  uncompleteSeriesOccurrence,
} from './seriesMutation'

const HEAD_DUE_MS = 1_700_000_000_000
const HEAD_END_MS = 1_700_003_600_000
const SLOT_MS = 1_700_086_400_000
const SLOT_END_MS = 1_700_090_000_000
const MOVED_DUE_MS = 1_700_172_800_000
const MOVED_END_MS = 1_700_176_400_000
const PRIOR_EXCEPTION_MS = 1_699_913_600_000
const LEGACY_EXCEPTION_DAY_MS = 1_699_833_600_000
const GOOGLE_SYNC_AT_MS = 1_699_000_000_000

const expectedSlotGoogleEvent = {
  eventId: 'evt_weekly',
  calendarId: 'cal_work',
  calendarName: 'Work',
  originalStartTimeUnix: SLOT_MS,
  instanceStartTimeUnix: SLOT_MS,
  syncAt: undefined,
  isTheOriginalTask: false,
}

const expectedMovedGoogleEvent = {
  eventId: 'evt_weekly',
  calendarId: 'cal_work',
  calendarName: 'Work',
  originalStartTimeUnix: SLOT_MS,
  instanceStartTimeUnix: MOVED_DUE_MS,
  syncAt: undefined,
  isTheOriginalTask: false,
}

const expectedCopiedHeadFields = {
  title: 'Weekly standup',
  description: 'Team sync',
  priority: 'High',
  teamId: 'team_a',
  tagIds: ['tag_sync'],
}

const seriesHead = () => ({
  _id: 'head_1',
  ownerId: 'user_1',
  teamId: 'team_a',
  status: 'active',
  title: 'Weekly standup',
  description: 'Team sync',
  priority: 'High',
  tagIds: ['tag_sync'],
  dueTime: HEAD_DUE_MS,
  endTime: HEAD_END_MS,
  googleEvent: {
    eventId: 'evt_weekly',
    calendarId: 'cal_work',
    calendarName: 'Work',
    syncAt: GOOGLE_SYNC_AT_MS,
    isTheOriginalTask: true,
  },
  recurrence: {
    rrule: 'FREQ=DAILY',
    timezone: 'UTC',
    isActive: true,
    rootTaskId: 'head_1',
    exceptionOccurrences: [PRIOR_EXCEPTION_MS],
    // LEFTOVER TOLERANCE (ADR-0016): pre-migration row — writers must not propagate this key.
    exceptionDates: [LEGACY_EXCEPTION_DAY_MS],
  },
})

const actor = { _id: 'user_1' }

const occurrenceFieldKeys = [
  'title',
  'description',
  'priority',
  'teamId',
  'tagIds',
  'dueTime',
  'endTime',
  'originalOccurrenceDueTime',
] as const

const googleEventKeys = [
  'eventId',
  'calendarId',
  'calendarName',
  'originalStartTimeUnix',
  'instanceStartTimeUnix',
  'syncAt',
  'isTheOriginalTask',
] as const

const ctxWithHead = () =>
  createMultiTableMockCtx({
    users: [actor],
    teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
    tasks: [seriesHead()],
    taskAttachments: [],
  })

const ctxWithKarineHead = () =>
  createMultiTableMockCtx({
    users: [actor],
    teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
    tasks: [omit(seriesHead(), 'googleEvent')],
    taskAttachments: [],
  })

const headFrom = (ctx: ReturnType<typeof ctxWithHead>) => find(ctx._data.tasks, { _id: 'head_1' })

describe('Series mutation split and detach Occurrence fields', () => {
  it('split copies Series head base fields, preserves duration, and stamps Google Event', async () => {
    const ctx = ctxWithHead()
    const saved = await split(ctx as never, actor as never, headFrom(ctx) as never, SLOT_MS, {})

    expect(pick(saved, occurrenceFieldKeys)).toEqual({
      ...expectedCopiedHeadFields,
      dueTime: SLOT_MS,
      endTime: SLOT_END_MS,
      originalOccurrenceDueTime: SLOT_MS,
    })
    expect(pick(get(saved, 'googleEvent'), googleEventKeys)).toEqual(expectedSlotGoogleEvent)

    const oldHead = headFrom(ctx)
    expect(get(oldHead, ['recurrence', 'endAt'])).toBe(1_700_086_399_999)
    expect(get(oldHead, ['recurrence', 'exceptionOccurrences'])).toEqual([PRIOR_EXCEPTION_MS])
    expect(get(saved, ['recurrence', 'exceptionOccurrences'])).toEqual([])
    // ADR-0016: writers never stamp the leftover exceptionDates key.
    expect(get(saved, ['recurrence', 'exceptionDates'])).toBeUndefined()
    expect(get(saved, ['recurrence', 'rootTaskId'])).toBe(get(saved, '_id'))
    expect(get(saved, ['recurrence', 'previousTaskId'])).toBe('head_1')
    expect(get(saved, ['recurrence', 'isActive'])).not.toBe(false)
  })

  it('detach copies the same Occurrence fields with Exception Occurrence topology', async () => {
    const ctx = ctxWithHead()
    const saved = await detach(ctx as never, actor as never, headFrom(ctx) as never, SLOT_MS, {})

    expect(pick(saved, occurrenceFieldKeys)).toEqual({
      ...expectedCopiedHeadFields,
      dueTime: SLOT_MS,
      endTime: SLOT_END_MS,
      originalOccurrenceDueTime: SLOT_MS,
    })
    expect(pick(get(saved, 'googleEvent'), googleEventKeys)).toEqual(expectedSlotGoogleEvent)

    const oldHead = headFrom(ctx)
    expect(get(oldHead, ['recurrence', 'endAt'])).toBeUndefined()
    expect(get(oldHead, ['recurrence', 'exceptionOccurrences'])).toEqual([PRIOR_EXCEPTION_MS, SLOT_MS])
    expect(get(saved, ['recurrence', 'isActive'])).toBe(false)
    expect(get(saved, ['recurrence', 'rootTaskId'])).toBe('head_1')
    expect(get(saved, ['recurrence', 'previousTaskId'])).toBe('head_1')
  })

  it('split and detach preserve duration when dueTime is updated', async () => {
    const fieldUpdates = { dueTime: MOVED_DUE_MS }
    const expectedMovedFields = {
      ...expectedCopiedHeadFields,
      dueTime: MOVED_DUE_MS,
      endTime: MOVED_END_MS,
      originalOccurrenceDueTime: SLOT_MS,
    }

    const splitCtx = ctxWithHead()
    const splitSaved = await split(
      splitCtx as never,
      actor as never,
      headFrom(splitCtx) as never,
      SLOT_MS,
      fieldUpdates,
    )
    expect(pick(splitSaved, occurrenceFieldKeys)).toEqual(expectedMovedFields)
    expect(pick(get(splitSaved, 'googleEvent'), googleEventKeys)).toEqual(expectedMovedGoogleEvent)

    const detachCtx = ctxWithHead()
    const detachSaved = await detach(
      detachCtx as never,
      actor as never,
      headFrom(detachCtx) as never,
      SLOT_MS,
      fieldUpdates,
    )
    expect(pick(detachSaved, occurrenceFieldKeys)).toEqual(expectedMovedFields)
    expect(pick(get(detachSaved, 'googleEvent'), googleEventKeys)).toEqual(expectedMovedGoogleEvent)
  })
})

const asWriteTarget = (
  writeTask: ReturnType<typeof seriesHead>,
  extras?: { loadedTask?: unknown; seriesTasks?: unknown[] },
) => ({
  loadedTask: extras?.loadedTask ?? writeTask,
  writeTask,
  seriesTasks: extras?.seriesTasks ?? [writeTask],
  rootTaskId: get(writeTask, ['recurrence', 'rootTaskId']) ?? get(writeTask, '_id'),
})

const materializedMember = () => ({
  _id: 'occ_slot',
  ownerId: 'user_1',
  teamId: 'team_a',
  status: 'completed',
  title: 'Weekly standup',
  dueTime: SLOT_MS,
  originalOccurrenceDueTime: SLOT_MS,
  recurrence: {
    rrule: 'FREQ=DAILY',
    timezone: 'UTC',
    isActive: false,
    rootTaskId: 'head_1',
    previousTaskId: 'head_1',
  },
})

describe('applyOccurrenceSlotWrite classify → execute', () => {
  it('is the Complete/Archive Occurrence interface; peel and materialize are not exported', () => {
    expect(get(seriesMutation, 'applyOccurrenceSlotWrite')).toEqual(expect.any(Function))
    expect(get(seriesMutation, 'peel')).toBeUndefined()
    expect(get(seriesMutation, 'materialize')).toBeUndefined()
  })

  it('hides occurrence-doc builders, truncate, reverse-peel, and member-sync helpers', () => {
    expect(get(seriesMutation, 'buildOccurrence')).toBeUndefined()
    expect(get(seriesMutation, 'buildDetachedGoogleEvent')).toBeUndefined()
    expect(get(seriesMutation, 'clearUnownedSlotExceptionsFromSeries')).toBeUndefined()
    expect(get(seriesMutation, 'capSeriesEndAtAtRoot')).toBeUndefined()
    expect(get(seriesMutation, 'syncHabitAcrossSeriesMembers')).toBeUndefined()
    expect(get(seriesMutation, 'syncRecurrenceIsActiveAcrossSeriesMembers')).toBeUndefined()
    expect(get(seriesMutation, 'applyFirstAttachInterval')).toBeUndefined()
    expect(get(seriesMutation, 'truncateSeriesForArchive')).toBeUndefined()
    expect(get(seriesMutation, 'truncateSeriesForDelete')).toBeUndefined()
    expect(get(seriesMutation, 'reversePeel')).toBeUndefined()
    expect(get(seriesMutation, 'cleanupMaterializedOccurrenceOnUncomplete')).toBeUndefined()
  })

  it('delete excepts the Slot when the Occurrence is Virtual-only', async () => {
    const ctx = ctxWithKarineHead()
    const saved = await applyOccurrenceSlotWrite(ctx as never, actor as never, {
      action: 'delete',
      writeTarget: asWriteTarget(headFrom(ctx) as never) as never,
      slotMs: SLOT_MS,
    })

    expect(get(saved, '_id')).toBe('head_1')
    expect(get(headFrom(ctx), ['recurrence', 'exceptionOccurrences'])).toEqual([PRIOR_EXCEPTION_MS, SLOT_MS])
    expect(headFrom(ctx)).toBeDefined()
  })

  it('delete excepts the Slot and deletes a Materialized row when present', async () => {
    const ctx = createMultiTableMockCtx({
      users: [actor],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [omit(seriesHead(), 'googleEvent'), materializedMember()],
      taskAttachments: [],
    })

    await applyOccurrenceSlotWrite(ctx as never, actor as never, {
      action: 'delete',
      writeTarget: asWriteTarget(headFrom(ctx) as never, {
        seriesTasks: [headFrom(ctx), find(ctx._data.tasks, { _id: 'occ_slot' })],
      }) as never,
      slotMs: SLOT_MS,
    })

    expect(get(headFrom(ctx), ['recurrence', 'exceptionOccurrences'])).toEqual([PRIOR_EXCEPTION_MS, SLOT_MS])
    expect(find(ctx._data.tasks, { _id: 'occ_slot' })).toBeUndefined()
    expect(headFrom(ctx)).toBeDefined()
  })

  it('complete of the current-open Slot peels a new live head and does not except the consumed Slot', async () => {
    const ctx = ctxWithKarineHead()
    const saved = await applyOccurrenceSlotWrite(ctx as never, actor as never, {
      action: 'complete',
      writeTarget: asWriteTarget(headFrom(ctx) as never) as never,
      slotMs: HEAD_DUE_MS,
    })

    const oldHead = headFrom(ctx)
    expect(get(oldHead, 'status')).toBe('completed')
    expect(get(oldHead, ['recurrence', 'isActive'])).toBe(false)
    expect(get(oldHead, ['recurrence', 'exceptionOccurrences'])).toEqual([PRIOR_EXCEPTION_MS])
    expect(get(saved, '_id')).not.toBe('head_1')
    expect(get(saved, 'status')).toBe('active')
    expect(get(saved, 'dueTime')).toBeGreaterThan(HEAD_DUE_MS)
    expect(get(saved, ['recurrence', 'isActive'])).not.toBe(false)
  })

  it('complete of a non-current Slot materializes a completed row and keeps the live head', async () => {
    const ctx = ctxWithKarineHead()
    const saved = await applyOccurrenceSlotWrite(ctx as never, actor as never, {
      action: 'complete',
      writeTarget: asWriteTarget(headFrom(ctx) as never) as never,
      slotMs: SLOT_MS,
    })

    expect(get(saved, 'status')).toBe('completed')
    expect(get(saved, 'originalOccurrenceDueTime')).toBe(SLOT_MS)
    expect(get(saved, '_id')).not.toBe('head_1')
    expect(get(headFrom(ctx), 'status')).toBe('active')
    expect(get(headFrom(ctx), ['recurrence', 'isActive'])).not.toBe(false)
    expect(get(headFrom(ctx), ['recurrence', 'exceptionOccurrences'])).toEqual([PRIOR_EXCEPTION_MS, SLOT_MS])
  })

  it('archive of the Karine current-open Slot peels a new live head and does not except the consumed Slot', async () => {
    const ctx = ctxWithKarineHead()
    const saved = await applyOccurrenceSlotWrite(ctx as never, actor as never, {
      action: 'archive',
      writeTarget: asWriteTarget(headFrom(ctx) as never) as never,
      slotMs: HEAD_DUE_MS,
    })

    const oldHead = headFrom(ctx)
    expect(get(saved, '_id')).toBe('head_1')
    expect(get(oldHead, 'status')).toBe('archived')
    expect(get(oldHead, ['recurrence', 'isActive'])).toBe(false)
    expect(get(oldHead, ['recurrence', 'exceptionOccurrences'])).toEqual([PRIOR_EXCEPTION_MS])
    const newHead = find(
      ctx._data.tasks,
      (task) => task._id !== 'head_1' && task.status === 'active' && task.recurrence?.isActive !== false,
    )
    expect(get(newHead, 'dueTime')).toBeGreaterThan(HEAD_DUE_MS)
    expect(get(newHead, ['recurrence', 'rootTaskId'])).toBe('head_1')
  })

  it('archive of a non-current Slot materializes an archived row and keeps the live head', async () => {
    const ctx = ctxWithKarineHead()
    const saved = await applyOccurrenceSlotWrite(ctx as never, actor as never, {
      action: 'archive',
      writeTarget: asWriteTarget(headFrom(ctx) as never) as never,
      slotMs: SLOT_MS,
    })

    expect(get(saved, 'status')).toBe('archived')
    expect(get(saved, 'originalOccurrenceDueTime') ?? get(saved, 'dueTime')).toBe(SLOT_MS)
    expect(get(saved, '_id')).not.toBe('head_1')
    expect(get(headFrom(ctx), 'status')).toBe('active')
    expect(get(headFrom(ctx), ['recurrence', 'exceptionOccurrences'])).toEqual([PRIOR_EXCEPTION_MS, SLOT_MS])
  })

  it('update this-and-following splits at the Slot', async () => {
    const ctx = ctxWithKarineHead()
    const saved = await applyOccurrenceSlotWrite(ctx as never, actor as never, {
      action: 'update',
      writeTarget: asWriteTarget(headFrom(ctx) as never) as never,
      slotMs: SLOT_MS,
      thisAndFollowing: true,
      fieldUpdates: {},
    })

    expect(get(headFrom(ctx), ['recurrence', 'endAt'])).toBe(SLOT_MS - 1)
    expect(get(saved, ['recurrence', 'rootTaskId'])).toBe(get(saved, '_id'))
    expect(get(saved, ['recurrence', 'previousTaskId'])).toBe('head_1')
    expect(get(saved, ['recurrence', 'isActive'])).not.toBe(false)
    expect(get(headFrom(ctx), ['recurrence', 'exceptionOccurrences'])).toEqual([PRIOR_EXCEPTION_MS])
  })

  it('update this Occurrence detaches at the Slot', async () => {
    const ctx = ctxWithKarineHead()
    const saved = await applyOccurrenceSlotWrite(ctx as never, actor as never, {
      action: 'update',
      writeTarget: asWriteTarget(headFrom(ctx) as never) as never,
      slotMs: SLOT_MS,
      thisAndFollowing: false,
      fieldUpdates: {},
    })

    expect(get(headFrom(ctx), ['recurrence', 'endAt'])).toBeUndefined()
    expect(get(headFrom(ctx), ['recurrence', 'exceptionOccurrences'])).toEqual([PRIOR_EXCEPTION_MS, SLOT_MS])
    expect(get(saved, ['recurrence', 'isActive'])).toBe(false)
    expect(get(saved, ['recurrence', 'rootTaskId'])).toBe('head_1')
    expect(get(saved, 'originalOccurrenceDueTime')).toBe(SLOT_MS)
  })

  it('complete of a Google Event current-open Slot peels a new live head', async () => {
    const ctx = ctxWithHead()
    const saved = await applyOccurrenceSlotWrite(ctx as never, actor as never, {
      action: 'complete',
      writeTarget: asWriteTarget(headFrom(ctx) as never) as never,
      slotMs: HEAD_DUE_MS,
    })

    expect(get(headFrom(ctx), 'status')).toBe('completed')
    expect(get(headFrom(ctx), ['recurrence', 'exceptionOccurrences'])).toEqual([PRIOR_EXCEPTION_MS])
    expect(get(saved, '_id')).not.toBe('head_1')
    expect(get(saved, 'status')).toBe('active')
  })

  it('archive of a Google Event current-open Slot is not a Series Slot write', async () => {
    const ctx = ctxWithHead()
    const saved = await applyOccurrenceSlotWrite(ctx as never, actor as never, {
      action: 'archive',
      writeTarget: asWriteTarget(headFrom(ctx) as never) as never,
      slotMs: HEAD_DUE_MS,
    })

    expect(saved).toBeNull()
    expect(get(headFrom(ctx), 'status')).toBe('active')
    expect(get(headFrom(ctx), ['recurrence', 'exceptionOccurrences'])).toEqual([PRIOR_EXCEPTION_MS])
  })

  it('returns null when Recurrence is off so Task write can take the simple path', async () => {
    const ctx = ctxWithKarineHead()
    const head = headFrom(ctx)
    head.recurrence = { ...head.recurrence, isActive: false }

    const saved = await applyOccurrenceSlotWrite(ctx as never, actor as never, {
      action: 'complete',
      writeTarget: asWriteTarget(head as never) as never,
      slotMs: HEAD_DUE_MS,
    })

    expect(saved).toBeNull()
    expect(get(headFrom(ctx), 'status')).toBe('active')
  })
})

const LATER_SLOT_MS = SLOT_MS + 86_400_000

const laterSibling = () => ({
  _id: 'later_1',
  ownerId: 'user_1',
  teamId: 'team_a',
  status: 'active',
  title: 'Weekly standup',
  dueTime: LATER_SLOT_MS,
  recurrence: {
    rrule: 'FREQ=DAILY',
    timezone: 'UTC',
    isActive: true,
    rootTaskId: 'head_1',
    previousTaskId: 'head_1',
  },
})

const ctxWithLaterSibling = () =>
  createMultiTableMockCtx({
    users: [actor],
    teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
    tasks: [omit(seriesHead(), 'googleEvent'), laterSibling()],
    taskAttachments: [],
  })

const writeTargetFromCtx = (ctx: ReturnType<typeof ctxWithLaterSibling>) =>
  asWriteTarget(headFrom(ctx) as never, { seriesTasks: ctx._data.tasks })

describe('archiveSeries / deleteSeries', () => {
  it('this-and-following archives the pivot Slot and archives later siblings', async () => {
    const ctx = ctxWithLaterSibling()
    const saved = await archiveSeries(ctx as never, actor as never, {
      writeTarget: writeTargetFromCtx(ctx) as never,
      slotMs: HEAD_DUE_MS,
      thisAndFollowing: true,
      eventTaskId: 'head_1',
    })

    expect(get(headFrom(ctx), 'status')).toBe('archived')
    expect(get(find(ctx._data.tasks, { _id: 'later_1' }), 'status')).toBe('archived')
    expect(get(saved, 'status')).toBe('archived')
  })

  it('full-series archive walks every member', async () => {
    const ctx = ctxWithLaterSibling()
    await archiveSeries(ctx as never, actor as never, {
      writeTarget: writeTargetFromCtx(ctx) as never,
      eventTaskId: 'head_1',
    })

    expect(get(headFrom(ctx), 'status')).toBe('archived')
    expect(get(find(ctx._data.tasks, { _id: 'later_1' }), 'status')).toBe('archived')
  })

  it('this-and-following without a Slot throws', async () => {
    const ctx = ctxWithLaterSibling()
    await expect(
      archiveSeries(ctx as never, actor as never, {
        writeTarget: writeTargetFromCtx(ctx) as never,
        thisAndFollowing: true,
        eventTaskId: 'head_1',
      }),
    ).rejects.toThrow(/occurrenceDueTime is required/i)
  })

  it('this-and-following deletes the pivot Slot, caps endAt, and deletes later siblings', async () => {
    const ctx = ctxWithLaterSibling()
    await deleteSeries(ctx as never, actor as never, {
      writeTarget: writeTargetFromCtx(ctx) as never,
      slotMs: HEAD_DUE_MS,
      thisAndFollowing: true,
      eventTaskId: 'head_1',
    })

    expect(headFrom(ctx)).toBeUndefined()
    expect(find(ctx._data.tasks, { _id: 'later_1' })).toBeUndefined()
  })

  it('full-series delete walks every member', async () => {
    const ctx = ctxWithLaterSibling()
    await deleteSeries(ctx as never, actor as never, {
      writeTarget: writeTargetFromCtx(ctx) as never,
      eventTaskId: 'head_1',
    })

    expect(headFrom(ctx)).toBeUndefined()
    expect(find(ctx._data.tasks, { _id: 'later_1' })).toBeUndefined()
  })
})

describe('uncompleteSeriesOccurrence', () => {
  it('reverse-peels a completed Series head and deletes the live successor', async () => {
    const ctx = createMultiTableMockCtx({
      users: [actor],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          ...omit(seriesHead(), 'googleEvent'),
          status: 'completed',
          completedAt: HEAD_DUE_MS + 3_600_000,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'head_1',
            endAt: HEAD_DUE_MS + 3_600_000,
          },
        },
        {
          ...laterSibling(),
          dueTime: HEAD_DUE_MS + 86_400_000,
        },
      ],
      taskAttachments: [],
    })

    const saved = await uncompleteSeriesOccurrence(ctx as never, actor as never, {
      task: headFrom(ctx) as never,
      eventTaskId: 'head_1',
    })

    expect(get(saved, 'status')).toBe('active')
    expect(get(headFrom(ctx), ['recurrence', 'isActive'])).toBe(true)
    expect(get(headFrom(ctx), ['recurrence', 'endAt'])).toBeUndefined()
    expect(find(ctx._data.tasks, { _id: 'later_1' })).toBeUndefined()
  })

  it('cleans up a materialized Occurrence at the Slot and keeps the live head', async () => {
    const ctx = createMultiTableMockCtx({
      users: [actor],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [omit(seriesHead(), 'googleEvent'), materializedMember()],
      taskAttachments: [],
    })

    const saved = await uncompleteSeriesOccurrence(ctx as never, actor as never, {
      task: await findUncompleteRow(ctx as never, headFrom(ctx) as never, SLOT_MS),
      eventTaskId: 'head_1',
    })

    expect(find(ctx._data.tasks, { _id: 'occ_slot' })).toBeUndefined()
    expect(get(saved, '_id')).toBe('head_1')
    expect(get(headFrom(ctx), 'status')).toBe('active')
  })

  it('returns undefined so Task write can take the simple path', async () => {
    const ctx = createMultiTableMockCtx({
      users: [actor],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'plain_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'completed',
          title: 'Once',
          completedAt: HEAD_DUE_MS,
        },
      ],
      taskAttachments: [],
    })

    const result = await uncompleteSeriesOccurrence(ctx as never, actor as never, {
      task: find(ctx._data.tasks, { _id: 'plain_1' }) as never,
      eventTaskId: 'plain_1',
    })

    expect(result).toBeUndefined()
    expect(get(find(ctx._data.tasks, { _id: 'plain_1' }), 'status')).toBe('completed')
  })
})

describe('attachTrackingOnCreate', () => {
  it('returns a first-attach Tracking Interval', () => {
    const tracking = attachTrackingOnCreate()
    expect(get(tracking, 'trackingIntervals')).toEqual([expect.objectContaining({ startAt: expect.any(Number) })])
    expect(get(tracking, ['trackingIntervals', 0, 'endAt'])).toBeUndefined()
  })

  it('syncs Tracking across Series members that already have it', async () => {
    const tracking = { trackingIntervals: [{ startAt: HEAD_DUE_MS }] }
    const ctx = createMultiTableMockCtx({
      users: [actor],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          ...omit(seriesHead(), 'googleEvent'),
          tracking,
        },
        {
          ...laterSibling(),
          tracking,
        },
        {
          _id: 'untracked_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Weekly standup',
          dueTime: LATER_SLOT_MS + 86_400_000,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'head_1',
            previousTaskId: 'head_1',
          },
        },
      ],
      taskAttachments: [],
    })

    const nextTracking = { trackingIntervals: [{ startAt: HEAD_DUE_MS, endAt: SLOT_MS }, { startAt: SLOT_MS }] }
    await attachTrackingOnCreate({
      ctx: ctx as never,
      seriesTasks: ctx._data.tasks as never,
      headTaskId: 'head_1',
      tracking: nextTracking,
    })

    expect(get(find(ctx._data.tasks, { _id: 'later_1' }), 'tracking')).toEqual(nextTracking)
    expect(get(find(ctx._data.tasks, { _id: 'untracked_1' }), 'tracking')).toBeUndefined()
  })
})
