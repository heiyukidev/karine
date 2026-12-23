import { describe, expect, it } from 'vitest'
import { find } from 'lodash'
import { DateTime } from 'luxon'
import { createMultiTableMockCtx } from '../tasks.interactions.fixture.test'
import type { ConvexTaskDoc } from './taskDoc'
import { getUnarchiveScopeForTask, unarchiveForUserInner } from './taskWrite'
import { resolveStatusOnUnarchive, resolveUnarchiveScope } from './taskUnarchive'

const timezone = 'America/New_York'

const TEAM = { _id: 'team_1', name: 'Acme', memberIds: ['user_1'], ownerIds: [], orgId: 'org_1' }

const user = { _id: 'user_1', clerkId: 'clerk_user_1' }

const unarchiveCtx = (tasks: ConvexTaskDoc[]) =>
  createMultiTableMockCtx({
    users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
    teams: [TEAM],
    teamMemberLinks: [],
    tasks,
  })

const t0 = DateTime.fromObject({ year: 2026, month: 7, day: 20, hour: 7 }, { zone: timezone }).toMillis()
const t1 = DateTime.fromObject({ year: 2026, month: 7, day: 21, hour: 7 }, { zone: timezone }).toMillis()

const archivedRoot = (): ConvexTaskDoc => ({
  _id: 'habit_root',
  title: 'Run',
  status: 'archived',
  priority: 'Neutral',
  ownerId: 'user_1',
  teamId: 'team_1',
  dueTime: t0,
  recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: false, rootTaskId: 'habit_root' },
})

const archivedHead = (): ConvexTaskDoc => ({
  ...archivedRoot(),
  _id: 'habit_next',
  dueTime: t1,
  recurrence: {
    rrule: 'FREQ=DAILY',
    timezone,
    isActive: true,
    rootTaskId: 'habit_root',
    previousTaskId: 'habit_root',
  },
})

const activeHead = (): ConvexTaskDoc => ({
  ...archivedHead(),
  _id: 'habit_live',
  status: 'active',
})

const archivedSingle = (): ConvexTaskDoc => ({
  _id: 'task_single',
  title: 'One-off',
  status: 'archived',
  priority: 'Neutral',
  ownerId: 'user_1',
  teamId: 'team_1',
  dueTime: t0,
})

const taskById = (ctx: { _data: Record<string, ConvexTaskDoc[]> }, id: string) => find(ctx._data.tasks, { _id: id })

describe('unarchiveForUserInner', () => {
  it('unarchives a non-recurring task alone', async () => {
    const ctx = unarchiveCtx([archivedSingle()])

    const result = await unarchiveForUserInner(ctx as never, user as never, { taskId: 'task_single' })

    expect(result?.status).toBe('active')
    expect(taskById(ctx, 'task_single')?.status).toBe('active')
  })

  it('unarchives only the opened member when the Series still has a live head', async () => {
    const ctx = unarchiveCtx([archivedRoot(), activeHead()])

    await unarchiveForUserInner(ctx as never, user as never, { taskId: 'habit_root' })

    expect(taskById(ctx, 'habit_root')?.status).toBe('active')
    expect(taskById(ctx, 'habit_live')?.status).toBe('active')
  })

  it('unarchives every archived member when the whole Series is archived', async () => {
    const ctx = unarchiveCtx([archivedRoot(), archivedHead()])

    await unarchiveForUserInner(ctx as never, user as never, { taskId: 'habit_next' })

    expect(taskById(ctx, 'habit_root')?.status).toBe('active')
    expect(taskById(ctx, 'habit_next')?.status).toBe('active')
  })

  it('restores a completed Materialized occurrence to completed on Series unarchive', async () => {
    const completedOcc: ConvexTaskDoc = {
      ...archivedHead(),
      _id: 'habit_completed_occ',
      dueTime: t0,
      completedAt: t0,
      originalOccurrenceDueTime: t0,
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone,
        isActive: false,
        rootTaskId: 'habit_root',
        previousTaskId: 'habit_root',
      },
    }
    const ctx = unarchiveCtx([archivedRoot(), archivedHead(), completedOcc])

    await unarchiveForUserInner(ctx as never, user as never, { taskId: 'habit_next' })

    expect(taskById(ctx, 'habit_completed_occ')?.status).toBe('completed')
    expect(taskById(ctx, 'habit_root')?.status).toBe('active')
    expect(taskById(ctx, 'habit_next')?.status).toBe('active')
  })

  it('returns the task unchanged when it is not archived', async () => {
    const live = activeHead()
    const ctx = unarchiveCtx([archivedRoot(), live])

    const result = await unarchiveForUserInner(ctx as never, user as never, { taskId: 'habit_live' })

    expect(result?._id).toBe('habit_live')
    expect(taskById(ctx, 'habit_root')?.status).toBe('archived')
  })

  it('rejects Google Calendar synced tasks', async () => {
    const googleTask: ConvexTaskDoc = {
      ...archivedSingle(),
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1' },
    }
    const ctx = unarchiveCtx([googleTask])

    await expect(unarchiveForUserInner(ctx as never, user as never, { taskId: 'task_single' })).rejects.toThrow(
      'Cannot unarchive Google Calendar synced tasks',
    )
  })
})

describe('getUnarchiveScopeForTask', () => {
  it('returns series when every member is archived', async () => {
    const ctx = unarchiveCtx([archivedRoot(), archivedHead()])

    expect(await getUnarchiveScopeForTask(ctx as never, user as never, 'habit_next')).toEqual({ scope: 'series' })
  })

  it('returns single when the Series still has a non-archived member', async () => {
    const ctx = unarchiveCtx([archivedRoot(), activeHead()])

    expect(await getUnarchiveScopeForTask(ctx as never, user as never, 'habit_root')).toEqual({ scope: 'single' })
  })

  it('returns single for a non-recurring archived task', async () => {
    const ctx = unarchiveCtx([archivedSingle()])

    expect(await getUnarchiveScopeForTask(ctx as never, user as never, 'task_single')).toEqual({ scope: 'single' })
  })

  it('returns null instead of throwing when the Task is not on the server (pending Create id)', async () => {
    const ctx = unarchiveCtx([archivedSingle()])

    expect(
      await getUnarchiveScopeForTask(ctx as never, user as never, '1ae2b316-02ec-4abb-8a10-7e2e43ae46e9'),
    ).toBeNull()
  })

  it('returns null instead of throwing when the user cannot write the Task', async () => {
    const ctx = unarchiveCtx([{ ...archivedSingle(), ownerId: 'user_other' }])

    expect(await getUnarchiveScopeForTask(ctx as never, user as never, 'task_single')).toBeNull()
  })
})

const baseHeadTask = (overrides: Partial<ConvexTaskDoc> = {}): ConvexTaskDoc => ({
  _id: 'habit_root',
  title: 'Morning run',
  status: 'active',
  priority: 'Neutral',
  ownerId: 'user_1',
  teamId: 'team_1',
  dueTime: DateTime.fromObject({ year: 2026, month: 3, day: 1, hour: 7 }, { zone: timezone }).toMillis(),
  tracking: {
    trackingIntervals: [
      { startAt: DateTime.fromObject({ year: 2026, month: 3, day: 10 }, { zone: timezone }).toMillis() },
    ],
  },
  recurrence: {
    rrule: 'FREQ=DAILY',
    timezone,
    isActive: true,
    rootTaskId: 'habit_root',
  },
  ...overrides,
})

describe('resolveUnarchiveScope', () => {
  const t0 = DateTime.fromObject({ year: 2026, month: 7, day: 20, hour: 7 }, { zone: timezone }).toMillis()
  const t1 = DateTime.fromObject({ year: 2026, month: 7, day: 21, hour: 7 }, { zone: timezone }).toMillis()

  const archivedRoot: ConvexTaskDoc = {
    _id: 'habit_root',
    title: 'Run',
    status: 'archived',
    priority: 'Neutral',
    ownerId: 'user_1',
    teamId: 'team_1',
    dueTime: t0,
    recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: false, rootTaskId: 'habit_root' },
  }

  const archivedHead: ConvexTaskDoc = {
    ...archivedRoot,
    _id: 'habit_next',
    status: 'archived',
    dueTime: t1,
    recurrence: {
      rrule: 'FREQ=DAILY',
      timezone,
      isActive: true,
      rootTaskId: 'habit_root',
      previousTaskId: 'habit_root',
    },
  }

  const activeHead: ConvexTaskDoc = {
    ...archivedHead,
    _id: 'habit_live',
    status: 'active',
  }

  it('returns series when every member is archived', () => {
    expect(resolveUnarchiveScope(archivedHead, [archivedRoot, archivedHead])).toBe('series')
  })

  it('returns single when the Series still has a non-archived member', () => {
    expect(resolveUnarchiveScope(archivedRoot, [archivedRoot, activeHead])).toBe('single')
  })

  it('returns series when inactive root is active but missing from index results', () => {
    const activeRoot: ConvexTaskDoc = { ...archivedRoot, status: 'active' }
    expect(resolveUnarchiveScope(archivedHead, [archivedHead], activeRoot)).toBe('series')
  })

  it('returns series when root is archived but missing from index results', () => {
    expect(resolveUnarchiveScope(archivedHead, [archivedHead], archivedRoot)).toBe('series')
  })

  it('returns single for a non-recurring archived task', () => {
    const archivedSingle: ConvexTaskDoc = {
      _id: 'task_single',
      title: 'One-off',
      status: 'archived',
      priority: 'Neutral',
      ownerId: 'user_1',
      teamId: 'team_1',
      dueTime: t0,
    }

    expect(resolveUnarchiveScope(archivedSingle, [archivedSingle])).toBe('single')
  })

  it('returns series when deleted members are the only non-archived tasks', () => {
    const deletedHead: ConvexTaskDoc = {
      ...archivedHead,
      _id: 'habit_deleted',
      status: 'deleted',
    }
    expect(resolveUnarchiveScope(archivedHead, [archivedRoot, archivedHead, deletedHead])).toBe('series')
  })

  it('returns series when completed Materialized occurrences are the only non-archived tasks', () => {
    const completedOccurrence: ConvexTaskDoc = {
      ...archivedHead,
      _id: 'habit_completed_occ',
      status: 'completed',
      dueTime: t0,
      completedAt: t0,
      originalOccurrenceDueTime: t0,
      tracking: { trackingIntervals: [{ startAt: t0 }] },
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone,
        isActive: false,
        rootTaskId: 'habit_root',
        previousTaskId: 'habit_root',
      },
    }
    expect(resolveUnarchiveScope(archivedHead, [archivedRoot, archivedHead, completedOccurrence])).toBe('series')
  })
})

describe('resolveStatusOnUnarchive', () => {
  const t0 = DateTime.fromObject({ year: 2026, month: 7, day: 20, hour: 7 }, { zone: timezone }).toMillis()
  const headTask = baseHeadTask()

  it('restores completed Materialized occurrences using completedAt', () => {
    const archivedCompleted: ConvexTaskDoc = {
      ...headTask,
      _id: 'completed_occ',
      status: 'archived',
      dueTime: t0,
      completedAt: t0,
      originalOccurrenceDueTime: t0,
      recurrence: {
        ...headTask.recurrence!,
        isActive: false,
        previousTaskId: 'habit_root',
      },
    }

    expect(resolveStatusOnUnarchive(archivedCompleted)).toBe('completed')
  })

  it('restores archived Materialized occurrences to active when the Series is fully archived', () => {
    const archivedArchivedOcc: ConvexTaskDoc = {
      ...headTask,
      _id: 'archived_occ',
      status: 'archived',
      dueTime: t0,
      originalOccurrenceDueTime: t0,
      recurrence: {
        ...headTask.recurrence!,
        isActive: false,
        previousTaskId: 'habit_root',
      },
    }

    expect(resolveStatusOnUnarchive(archivedArchivedOcc)).toBe('active')
  })

  it('restores a single archived occurrence to active when the Series is not fully archived', () => {
    const archivedOccurrence: ConvexTaskDoc = {
      ...headTask,
      _id: 'archived_occ',
      status: 'archived',
      dueTime: t0,
      originalOccurrenceDueTime: t0,
      recurrence: {
        ...headTask.recurrence!,
        isActive: false,
        previousTaskId: 'habit_root',
      },
    }
    expect(resolveStatusOnUnarchive(archivedOccurrence)).toBe('active')
  })

  it('restores Series heads and roots to active', () => {
    const archivedHead: ConvexTaskDoc = {
      ...headTask,
      _id: 'habit_next',
      status: 'archived',
      recurrence: {
        ...headTask.recurrence!,
        isActive: true,
        previousTaskId: 'habit_root',
      },
    }

    expect(resolveStatusOnUnarchive(archivedHead)).toBe('active')
  })
})
