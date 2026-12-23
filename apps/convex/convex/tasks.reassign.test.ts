import { describe, expect, it } from 'vitest'
import { filter, get, map } from 'lodash'
import { DateTime } from 'luxon'
import { reassignCalendarTasksHandler } from './lib/googleTaskSync'
import {
  listForBackendHandler,
  updateForCurrentUserHandler,
  createForCurrentUserHandler,
  markAsCompletedHandler,
  markAsUncompletedHandler,
  skipNextOccurrenceHandler,
  archiveForCurrentUserHandler,
  deleteForCurrentUserHandler,
} from './tasks'

const googleCalendarSync = {
  googleEvent: {
    eventId: 'google_test_event',
    calendarId: 'google_test_calendar',
  },
}

const createMockCtx = (initialTasks: any[]) => {
  const tasks = initialTasks.map((t) => ({ ...t }))

  const matchIndex = (indexFn: (q: any) => any) => {
    const constraints: [string, any][] = []
    const q: any = {
      eq: (field: string, value: any) => {
        constraints.push([field, value])
        return q
      },
    }
    indexFn(q)
    return filter(tasks, (item) => constraints.every(([field, value]) => get(item, field) === value))
  }

  return {
    db: {
      normalizeId: (_table: string, id: string) => id,
      query: (_table: string) => ({
        withIndex: (_name: string, indexFn: any) => ({
          collect: async () => matchIndex(indexFn),
          unique: async () => matchIndex(indexFn)[0] ?? null,
          take: async (n: number) => matchIndex(indexFn).slice(0, n),
        }),
        collect: async () => [...tasks],
      }),
      get: async (id: any) => tasks.find((t) => t._id === id) ?? null,
      patch: async (id: any, patch: Record<string, unknown>) => {
        const idx = tasks.findIndex((t) => t._id === id)
        if (idx >= 0) tasks[idx] = { ...tasks[idx], ...patch }
      },
      insert: async (_table: string, doc: any) => {
        const id = `gen_${Math.random().toString(36).slice(2)}`
        tasks.push({ ...doc, _id: id })
        return id
      },
    },
    _tasks: tasks,
  }
}

describe('reassignCalendarTasksHandler', () => {
  const futureMs = Date.now() + 86_400_000

  it('reassigns matching calendar tasks to target team', async () => {
    const ctx = createMockCtx([
      {
        _id: 't1',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: { calendarId: 'cal_1' },
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'user_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBe(1)
    expect(ctx._tasks[0].teamId).toBe('new_team')
  })

  it('cascades teamId to direct child subtasks', async () => {
    const ctx = createMockCtx([
      {
        _id: 'parent',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: { calendarId: 'cal_1' },
      },
      {
        _id: 'child_1',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        parentId: 'parent',
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'user_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBe(2)
    expect(ctx._tasks[0].teamId).toBe('new_team')
    expect(ctx._tasks[1].teamId).toBe('new_team')
  })

  it('cascades teamId to nested descendant subtasks', async () => {
    const ctx = createMockCtx([
      {
        _id: 'root',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: { calendarId: 'cal_1' },
      },
      {
        _id: 'child',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        parentId: 'root',
      },
      {
        _id: 'grandchild',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        parentId: 'child',
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'user_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBe(3)
    expect(ctx._tasks[0].teamId).toBe('new_team')
    expect(ctx._tasks[1].teamId).toBe('new_team')
    expect(ctx._tasks[2].teamId).toBe('new_team')
  })

  it('does not reassign tasks with different calendarId', async () => {
    const ctx = createMockCtx([
      {
        _id: 't1',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: { calendarId: 'other_cal' },
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'user_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBe(0)
    expect(ctx._tasks[0].teamId).toBe('old_team')
  })

  it('does not reassign past tasks', async () => {
    const pastMs = Date.now() - 86_400_000
    const ctx = createMockCtx([
      {
        _id: 't1',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: pastMs,
        googleEvent: { calendarId: 'cal_1' },
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'user_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBe(0)
    expect(ctx._tasks[0].teamId).toBe('old_team')
  })

  it('skips descendants already in target team', async () => {
    const ctx = createMockCtx([
      {
        _id: 'parent',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: { calendarId: 'cal_1' },
      },
      {
        _id: 'child_already',
        ownerId: 'user_1',
        teamId: 'new_team',
        status: 'active',
        parentId: 'parent',
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'user_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBe(1)
    expect(ctx._tasks[0].teamId).toBe('new_team')
    expect(ctx._tasks[1].teamId).toBe('new_team')
  })

  it('traverses through intermediate child already in target team to reach grandchild', async () => {
    const ctx = createMockCtx([
      {
        _id: 'parent',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: { calendarId: 'cal_1' },
      },
      {
        _id: 'child_already',
        ownerId: 'user_1',
        teamId: 'new_team',
        status: 'active',
        parentId: 'parent',
      },
      {
        _id: 'grandchild',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        parentId: 'child_already',
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'user_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBe(2)
    expect(ctx._tasks[0].teamId).toBe('new_team')
    expect(ctx._tasks[1].teamId).toBe('new_team')
    expect(ctx._tasks[2].teamId).toBe('new_team')
  })

  it('reassigns active recurring template with past dueTime but future occurrences', async () => {
    const pastMs = Date.now() - 86_400_000
    const ctx = createMockCtx([
      {
        _id: 'recurring_past',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: pastMs,
        googleEvent: { calendarId: 'cal_1' },
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone: 'UTC',
          isActive: true,
          rootTaskId: 'recurring_past',
        },
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'user_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBe(1)
    expect(ctx._tasks[0].teamId).toBe('new_team')
  })

  it('skips active recurring template whose endAt is in the past', async () => {
    const pastMs = Date.now() - 86_400_000 * 2
    const ctx = createMockCtx([
      {
        _id: 'recurring_ended',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: pastMs,
        googleEvent: { calendarId: 'cal_1' },
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone: 'UTC',
          isActive: true,
          endAt: Date.now() - 86_400_000,
          rootTaskId: 'recurring_ended',
        },
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'user_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBe(0)
    expect(ctx._tasks[0].teamId).toBe('old_team')
  })

  it('cascades canonical ownerId to descendants with legacy ownerId', async () => {
    const ctx = createMockCtx([
      {
        _id: 'root',
        ownerId: 'mongo_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: { calendarId: 'cal_1' },
      },
      {
        _id: 'child',
        ownerId: 'mongo_1',
        teamId: 'old_team',
        status: 'active',
        parentId: 'root',
      },
      {
        _id: 'grandchild',
        ownerId: 'mongo_1',
        teamId: 'old_team',
        status: 'active',
        parentId: 'child',
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'convex_1',
      fallbackOwnerId: 'mongo_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBe(3)
    expect(ctx._tasks[0].teamId).toBe('new_team')
    expect(ctx._tasks[0].ownerId).toBe('convex_1')
    expect(ctx._tasks[1].teamId).toBe('new_team')
    expect(ctx._tasks[1].ownerId).toBe('convex_1')
    expect(ctx._tasks[2].teamId).toBe('new_team')
    expect(ctx._tasks[2].ownerId).toBe('convex_1')
  })

  it('repairs stale descendant teamId/ownerId under already-moved calendar root on rerun', async () => {
    const ctx = createMockCtx([
      {
        _id: 'root_already',
        ownerId: 'convex_1',
        teamId: 'new_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: { calendarId: 'cal_1' },
      },
      {
        _id: 'child_stale',
        ownerId: 'mongo_1',
        teamId: 'old_team',
        status: 'active',
        parentId: 'root_already',
      },
      {
        _id: 'grandchild_stale',
        ownerId: 'mongo_1',
        teamId: 'old_team',
        status: 'active',
        parentId: 'child_stale',
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'convex_1',
      fallbackOwnerId: 'mongo_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBeGreaterThanOrEqual(2)
    expect(ctx._tasks[0].teamId).toBe('new_team')
    expect(ctx._tasks[1].teamId).toBe('new_team')
    expect(ctx._tasks[1].ownerId).toBe('convex_1')
    expect(ctx._tasks[2].teamId).toBe('new_team')
    expect(ctx._tasks[2].ownerId).toBe('convex_1')
  })

  it('repairs stale ownerId on already-moved calendar root and its descendants on rerun', async () => {
    const ctx = createMockCtx([
      {
        _id: 'root_stale_owner',
        ownerId: 'mongo_1',
        teamId: 'new_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: { calendarId: 'cal_1' },
      },
      {
        _id: 'child_stale',
        ownerId: 'mongo_1',
        teamId: 'old_team',
        status: 'active',
        parentId: 'root_stale_owner',
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'convex_1',
      fallbackOwnerId: 'mongo_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBeGreaterThanOrEqual(2)
    expect(ctx._tasks[0].teamId).toBe('new_team')
    expect(ctx._tasks[0].ownerId).toBe('convex_1')
    expect(ctx._tasks[1].teamId).toBe('new_team')
    expect(ctx._tasks[1].ownerId).toBe('convex_1')
  })

  it('uses fallbackOwnerId to find tasks', async () => {
    const ctx = createMockCtx([
      {
        _id: 't1',
        ownerId: 'mongo_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: { calendarId: 'cal_1' },
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'convex_1',
      fallbackOwnerId: 'mongo_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBe(1)
    expect(ctx._tasks[0].teamId).toBe('new_team')
  })

  it('scopes by googleCalendarId when two accounts share same raw calendarId', async () => {
    const ctx = createMockCtx([
      {
        _id: 't_account_a',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: {
          calendarId: 'shared@group.calendar.google.com',
          googleCalendarId: 'gcal_account_a',
        },
      },
      {
        _id: 't_account_b',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: {
          calendarId: 'shared@group.calendar.google.com',
          googleCalendarId: 'gcal_account_b',
        },
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'user_1',
      calendarId: 'shared@group.calendar.google.com',
      targetTeamId: 'new_team',
      googleCalendarId: 'gcal_account_a',
    })

    expect(count).toBe(1)
    expect(ctx._tasks[0].teamId).toBe('new_team')
    expect(ctx._tasks[1].teamId).toBe('old_team')
  })

  it('falls back to calendarId matching for legacy tasks without googleCalendarId', async () => {
    const ctx = createMockCtx([
      {
        _id: 't_legacy',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: { calendarId: 'cal_1' },
      },
      {
        _id: 't_new',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: {
          calendarId: 'cal_1',
          googleCalendarId: 'gcal_123',
        },
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'user_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
      googleCalendarId: 'gcal_123',
    })

    expect(count).toBe(2)
    expect(ctx._tasks[0].teamId).toBe('new_team')
    expect(ctx._tasks[1].teamId).toBe('new_team')
  })

  it('only reassigns calendarId-matched tasks when no googleCalendarId provided (backward compat)', async () => {
    const ctx = createMockCtx([
      {
        _id: 't1',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: {
          calendarId: 'cal_1',
          googleCalendarId: 'gcal_a',
        },
      },
      {
        _id: 't2',
        ownerId: 'user_1',
        teamId: 'old_team',
        status: 'active',
        dueTime: futureMs,
        googleEvent: {
          calendarId: 'cal_1',
          googleCalendarId: 'gcal_b',
        },
      },
    ])

    const count = await reassignCalendarTasksHandler(ctx as any, {
      ownerId: 'user_1',
      calendarId: 'cal_1',
      targetTeamId: 'new_team',
    })

    expect(count).toBe(2)
    expect(ctx._tasks[0].teamId).toBe('new_team')
    expect(ctx._tasks[1].teamId).toBe('new_team')
  })
})

// Filter/window/expansion/sort recipe cases live on the Planning list interface in lib/planningList.test.ts;
// these cover the thin adapter's row fetching plus one expansion wiring smoke.
describe('listForBackendHandler', () => {
  it('returns tasks matching team and status filters', async () => {
    const ctx = createMockCtx([
      {
        _id: 't1',
        ownerId: 'user_1',
        teamId: 'team_a',
        status: 'active',
        priority: 'Neutral',
        title: 'Task one',
        dueTime: 1_700_000_000_000,
      },
      {
        _id: 't2',
        ownerId: 'user_2',
        teamId: 'team_a',
        status: 'completed',
        priority: 'High',
        title: 'Task two',
        dueTime: 1_700_000_000_000,
      },
    ])

    const result = await listForBackendHandler(ctx as any, {
      ownerId: 'user_1',
      teamIds: ['team_a'],
      status: 'active',
    })

    expect(result).toHaveLength(1)
    expect(result[0]._id).toBe('t1')
  })

  it('includes tasks from all provided teams, not just owner tasks', async () => {
    const ctx = createMockCtx([
      {
        _id: 't1',
        ownerId: 'user_1',
        teamId: 'team_a',
        status: 'active',
        priority: 'Neutral',
        title: 'My task',
        dueTime: 1_700_000_000_000,
      },
      {
        _id: 't2',
        ownerId: 'user_2',
        teamId: 'team_a',
        status: 'active',
        priority: 'High',
        title: 'Colleague task',
        dueTime: 1_700_000_000_000,
      },
    ])

    const result = await listForBackendHandler(ctx as any, {
      ownerId: 'user_1',
      teamIds: ['team_a'],
      status: 'active',
    })

    expect(result).toHaveLength(2)
  })

  it('keeps Google Event Series as persisted head only without virtual occurrence cards', async () => {
    const baseDue = 1_700_000_000_000
    const dayMs = 86_400_000
    const windowStart = baseDue
    const windowEnd = baseDue + 4 * dayMs

    const ctx = createMockCtx([
      {
        _id: 'recurring_1',
        ownerId: 'user_1',
        teamId: 'team_a',
        status: 'active',
        priority: 'Neutral',
        title: 'Daily standup',
        dueTime: baseDue,
        endTime: baseDue + 3_600_000,
        ...googleCalendarSync,
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone: 'UTC',
          isActive: true,
          rootTaskId: 'recurring_1',
        },
      },
    ])

    const result = await listForBackendHandler(ctx as any, {
      ownerId: 'user_1',
      teamIds: ['team_a'],
      status: 'active',
      afterDueDate: windowStart,
      beforeDueDate: windowEnd,
    })

    const virtualIds = result.map((t: any) => t._id as string).filter((id: string) => id.startsWith('recurring_1::'))

    expect(virtualIds).toHaveLength(0)
    expect(result.some((t: any) => t._id === 'recurring_1')).toBe(true)
  })

  it('falls back to owner-based listing when no teamIds provided', async () => {
    const ctx = createMockCtx([
      {
        _id: 't1',
        ownerId: 'user_1',
        teamId: 'team_a',
        status: 'active',
        priority: 'Neutral',
        title: 'My task',
        dueTime: 1_700_000_000_000,
      },
      {
        _id: 't2',
        ownerId: 'user_2',
        teamId: 'team_a',
        status: 'active',
        priority: 'Neutral',
        title: 'Other task',
        dueTime: 1_700_000_000_000,
      },
    ])

    const result = await listForBackendHandler(ctx as any, {
      ownerId: 'user_1',
      status: 'active',
    })

    expect(result).toHaveLength(1)
    expect(result[0]._id).toBe('t1')
  })

  it('includes owner-only tasks without teamId when teamIds are provided', async () => {
    const ctx = createMockCtx([
      {
        _id: 't_team',
        ownerId: 'user_1',
        teamId: 'team_a',
        status: 'active',
        priority: 'Neutral',
        title: 'Team task',
        dueTime: 1_700_000_000_000,
      },
      {
        _id: 't_owner_only',
        ownerId: 'user_1',
        teamId: '',
        status: 'active',
        priority: 'Neutral',
        title: 'Personal task',
        dueTime: 1_700_000_000_000,
      },
      {
        _id: 't_other',
        ownerId: 'user_2',
        teamId: '',
        status: 'active',
        priority: 'Neutral',
        title: 'Other user task',
        dueTime: 1_700_000_000_000,
      },
    ])

    const result = await listForBackendHandler(ctx as any, {
      ownerId: 'user_1',
      teamIds: ['team_a'],
      status: 'active',
    })

    const ids = map(result, (t: any) => t._id)
    expect(ids).toContain('t_team')
    expect(ids).toContain('t_owner_only')
    expect(ids).not.toContain('t_other')
  })

  it('deduplicates when owner-only task also appears in team results', async () => {
    const ctx = createMockCtx([
      {
        _id: 't_both',
        ownerId: 'user_1',
        teamId: 'team_a',
        status: 'active',
        priority: 'Neutral',
        title: 'Team task',
        dueTime: 1_700_000_000_000,
      },
    ])

    const result = await listForBackendHandler(ctx as any, {
      ownerId: 'user_1',
      teamIds: ['team_a'],
      status: 'active',
    })

    expect(result).toHaveLength(1)
  })

  it('finds tasks via fallbackOwnerId when primary ownerId has no tasks', async () => {
    const ctx = createMockCtx([
      {
        _id: 't_legacy',
        ownerId: 'mongo_legacy_id',
        teamId: 'team_a',
        status: 'active',
        priority: 'Neutral',
        title: 'Legacy owned task',
        dueTime: 1_700_000_000_000,
      },
    ])

    const result = await listForBackendHandler(ctx as any, {
      ownerId: 'convex_user_id',
      fallbackOwnerId: 'mongo_legacy_id',
      teamIds: ['team_a'],
      status: 'active',
    })

    expect(result).toHaveLength(1)
    expect(result[0]._id).toBe('t_legacy')
  })
})

const createMultiTableMockCtx = (tables: Record<string, any[]>, identity = { subject: 'clerk_user_1' }) => {
  const data: Record<string, any[]> = {}
  for (const [table, docs] of Object.entries(tables)) {
    data[table] = docs.map((d) => ({ ...d }))
  }

  const matchIndex = (docs: any[], indexFn: (q: any) => any) => {
    const constraints: [string, any][] = []
    const q: any = {
      eq: (field: string, value: any) => {
        constraints.push([field, value])
        return q
      },
    }
    indexFn(q)
    return filter(docs, (item) => constraints.every(([field, value]) => get(item, field) === value))
  }

  return {
    auth: {
      getUserIdentity: async () => identity,
    },
    db: {
      normalizeId: (_table: string, id: string) => id,
      query: (table: string) => ({
        withIndex: (_name: string, indexFn: any) => ({
          collect: async () => matchIndex(data[table] ?? [], indexFn),
          unique: async () => matchIndex(data[table] ?? [], indexFn)[0] ?? null,
          take: async (n: number) => matchIndex(data[table] ?? [], indexFn).slice(0, n),
        }),
        collect: async () => [...(data[table] ?? [])],
      }),
      get: async (id: any) => {
        for (const docs of Object.values(data)) {
          const found = docs.find((d: any) => d._id === id)
          if (found) return found
        }
        return null
      },
      patch: async (id: any, patch: Record<string, unknown>) => {
        for (const docs of Object.values(data)) {
          const idx = docs.findIndex((d: any) => d._id === id)
          if (idx >= 0) {
            docs[idx] = { ...docs[idx], ...patch }
            return
          }
        }
      },
      insert: async (table: string, doc: any) => {
        const id = `gen_${Math.random().toString(36).slice(2)}`
        if (!data[table]) data[table] = []
        data[table].push({ ...doc, _id: id })
        return id
      },
      delete: async (id: any) => {
        for (const docs of Object.values(data)) {
          const idx = docs.findIndex((d: any) => d._id === id)
          if (idx >= 0) {
            docs.splice(idx, 1)
            return
          }
        }
      },
    },
    _data: data,
  }
}

describe('createForCurrentUserHandler — parentId ignored while subtasks disabled', () => {
  it('does not set parentId or inherit memberships when parentId is sent', async () => {
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'parent_in_b',
          ownerId: 'user_1',
          teamId: 'team_b',
          status: 'active',
          title: 'Parent in team B',
        },
      ],
      taskMemberships: [
        {
          _id: 'membership_parent',
          taskId: 'parent_in_b',
          userId: 'recipient_1',
          teamId: null,
          grantedByUserId: 'user_1',
          grantedAt: Date.now(),
          source: 'direct',
        },
      ],
    })

    const result = await createForCurrentUserHandler(ctx as any, {
      title: 'New task',
      teamId: 'team_a',
      parentId: 'parent_in_b',
    })

    expect(result).toBeDefined()
    expect(result!.parentId).toBeUndefined()
    expect(ctx._data.taskMemberships).toHaveLength(1)
    expect(ctx._data.taskMemberships[0].taskId).toBe('parent_in_b')
  })
})

describe('updateForCurrentUserHandler — parentId ignored while subtasks disabled', () => {
  it('does not reparent on plain update when parentId is sent', async () => {
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'task_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Task in team A',
        },
        {
          _id: 'parent_in_b',
          ownerId: 'user_1',
          teamId: 'team_b',
          status: 'active',
          title: 'Parent in team B',
        },
      ],
    })

    const result = await updateForCurrentUserHandler(ctx as any, {
      taskId: 'task_1',
      parentId: 'parent_in_b',
      title: 'Updated title',
    })

    expect(result).toBeDefined()
    expect(result!.title).toBe('Updated title')
    expect(result!.parentId).toBeUndefined()
  })

  it('preserves existing parentId when unrelated fields are updated', async () => {
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'task_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Child task',
          parentId: 'existing_parent',
        },
        {
          _id: 'existing_parent',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Existing parent',
        },
      ],
    })

    const result = await updateForCurrentUserHandler(ctx as any, {
      taskId: 'task_1',
      title: 'Renamed child',
    })

    expect(result).toBeDefined()
    expect(result!.title).toBe('Renamed child')
    expect(result!.parentId).toBe('existing_parent')
  })

  it('ignores parentId on recurrence branches', async () => {
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'task_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Recurring task',
          dueTime: 1_700_000_000_000,
          endTime: 1_700_003_600_000,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'task_1',
          },
        },
        {
          _id: 'valid_parent',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Valid parent',
        },
      ],
    })

    const result = await updateForCurrentUserHandler(ctx as any, {
      taskId: 'task_1',
      occurrenceDueTime: 1_700_086_400_000,
      updateAllNext: true,
      parentId: 'valid_parent',
    })

    expect(result).toBeDefined()
    expect(result!.parentId).toBeUndefined()
  })
})

describe('updateAllNext split — recurrence exception inheritance', () => {
  it('does not copy parent exceptionOccurrences or legacy exceptionDates onto the new series head when recurrence fields are omitted', async () => {
    const occurrenceMs = 1_700_000_360_000
    const legacyDay = DateTime.fromMillis(occurrenceMs, { zone: 'UTC' }).startOf('day').toMillis()
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'task_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Recurring task',
          dueTime: 1_700_000_000_000,
          endTime: 1_700_003_600_000,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'task_1',
            exceptionDates: [legacyDay],
            exceptionOccurrences: [occurrenceMs],
          },
        },
      ],
    })

    await updateForCurrentUserHandler(ctx as any, {
      taskId: 'task_1',
      occurrenceDueTime: 1_700_086_400_000,
      updateAllNext: true,
      title: 'Split head',
    })

    const newHead = (ctx._data.tasks as any[]).find((t) => t.recurrence?.previousTaskId === 'task_1')
    expect(newHead).toBeDefined()
    expect(newHead.recurrence.exceptionOccurrences).toEqual([])
    // ADR-0016: writers never stamp the leftover exceptionDates key.
    expect(newHead.recurrence.exceptionDates).toBeUndefined()
  })
})

describe('exceptionOccurrences mutations', () => {
  it('markAsCompleted stores the exact virtual occurrence timestamp on the template', async () => {
    const slot = Date.UTC(2026, 0, 10, 13, 0, 0)
    const anchor = Date.UTC(2026, 0, 10, 9, 0, 0)
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'task_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Hourly',
          dueTime: anchor,
          endTime: anchor + 3_600_000,
          recurrence: {
            rrule: 'FREQ=HOURLY;INTERVAL=1',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'task_1',
            exceptionOccurrences: [],
          },
        },
      ],
    })

    await markAsCompletedHandler(ctx as any, {
      taskId: 'task_1',
      occurrenceDueTime: slot,
    })

    const head = ctx._data.tasks.find((t: any) => t._id === 'task_1')
    expect(head.recurrence.exceptionOccurrences).toContain(slot)
  })

  it('skipNextOccurrence records only the skipped hourly slot', async () => {
    const anchor = Date.UTC(2026, 0, 10, 9, 0, 0)
    const skipTarget = Date.UTC(2026, 0, 10, 14, 0, 0)
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'task_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Hourly',
          dueTime: anchor,
          recurrence: {
            rrule: 'FREQ=HOURLY;INTERVAL=1',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'task_1',
            exceptionOccurrences: [],
          },
        },
      ],
    })

    await skipNextOccurrenceHandler(ctx as any, {
      taskId: 'task_1',
      occurrenceDueTime: skipTarget,
    })

    const head = ctx._data.tasks.find((t: any) => t._id === 'task_1')
    expect(head.recurrence.exceptionOccurrences).toEqual([skipTarget])
  })

  it('skipNextOccurrence resolves the next slot past completed Series members', async () => {
    const anchor = Date.UTC(2026, 0, 10, 9, 0, 0)
    const completedSlot = Date.UTC(2026, 0, 11, 9, 0, 0)
    const expectedSkip = Date.UTC(2026, 0, 12, 9, 0, 0)
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'task_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Daily',
          dueTime: anchor,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'task_1',
            exceptionOccurrences: [],
          },
        },
        {
          _id: 'child_done',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'completed',
          title: 'Daily',
          dueTime: completedSlot,
          originalOccurrenceDueTime: completedSlot,
          completedAt: completedSlot,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'task_1',
            previousTaskId: 'task_1',
          },
        },
      ],
    })

    await skipNextOccurrenceHandler(ctx as any, { taskId: 'task_1' })

    const head = ctx._data.tasks.find((t: any) => t._id === 'task_1')
    expect(head.recurrence.exceptionOccurrences).toEqual([expectedSkip])
  })

  it('markAsUncompleted drops exceptionOccurrences slot when uncompleting removes the last owner', async () => {
    const slot = Date.UTC(2026, 0, 10, 15, 0, 0)
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'task_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Template',
          dueTime: Date.UTC(2026, 0, 10, 9, 0, 0),
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'task_1',
            exceptionOccurrences: [slot],
          },
        },
        {
          _id: 'child_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'completed',
          title: 'Instance',
          dueTime: slot,
          originalOccurrenceDueTime: slot,
          completedAt: Date.now(),
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'task_1',
            previousTaskId: 'task_1',
          },
        },
      ],
    })

    await markAsUncompletedHandler(ctx as any, { taskId: 'child_1' })

    const template = ctx._data.tasks.find((t: any) => t._id === 'task_1')
    expect(template.recurrence.exceptionOccurrences).toEqual([])
  })

  it('markAsUncompleted clears exceptionOccurrences on live head after series peel', async () => {
    const slot = Date.UTC(2026, 0, 10, 13, 0, 0)
    const anchor = Date.UTC(2026, 0, 10, 15, 0, 0)
    const nextAnchor = Date.UTC(2026, 0, 10, 16, 0, 0)
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'task_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'completed',
          title: 'Hourly',
          dueTime: anchor,
          endTime: anchor + 3_600_000,
          completedAt: Date.now(),
          recurrence: {
            rrule: 'FREQ=HOURLY;INTERVAL=1',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'task_1',
            exceptionOccurrences: [slot],
          },
        },
        {
          _id: 'task_2',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Hourly',
          dueTime: nextAnchor,
          endTime: nextAnchor + 3_600_000,
          recurrence: {
            rrule: 'FREQ=HOURLY;INTERVAL=1',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'task_1',
            previousTaskId: 'task_1',
            exceptionOccurrences: [slot],
          },
        },
        {
          _id: 'child_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'completed',
          title: 'Instance',
          dueTime: slot,
          originalOccurrenceDueTime: slot,
          completedAt: Date.now(),
          recurrence: {
            rrule: 'FREQ=HOURLY;INTERVAL=1',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'task_1',
            previousTaskId: 'task_1',
          },
        },
      ],
    })

    await markAsUncompletedHandler(ctx as any, { taskId: 'child_1' })

    const liveHead = ctx._data.tasks.find((t: any) => t._id === 'task_2')
    const peeledHead = ctx._data.tasks.find((t: any) => t._id === 'task_1')
    expect(liveHead.recurrence.exceptionOccurrences).toEqual([])
    expect(peeledHead.recurrence.exceptionOccurrences).toEqual([])
    expect(ctx._data.tasks.find((t: any) => t._id === 'child_1')).toBeUndefined()
  })

  it('markAsUncompleted keeps exceptionOccurrences when another member still owns the slot', async () => {
    const slot = Date.UTC(2026, 0, 10, 15, 0, 0)
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'task_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Template',
          dueTime: Date.UTC(2026, 0, 10, 9, 0, 0),
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'task_1',
            exceptionOccurrences: [slot],
          },
        },
        {
          _id: 'child_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'completed',
          title: 'Instance A',
          dueTime: slot,
          originalOccurrenceDueTime: slot,
          completedAt: Date.now(),
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'task_1',
            previousTaskId: 'task_1',
          },
        },
        {
          _id: 'child_2',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'completed',
          title: 'Instance B',
          dueTime: slot,
          originalOccurrenceDueTime: slot,
          completedAt: Date.now(),
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'task_1',
            previousTaskId: 'task_1',
          },
        },
      ],
    })

    await markAsUncompletedHandler(ctx as any, { taskId: 'child_1' })

    const template = ctx._data.tasks.find((t: any) => t._id === 'task_1')
    expect(template.recurrence.exceptionOccurrences).toEqual([slot])
    expect(ctx._data.tasks.find((t: any) => t._id === 'child_2')).toBeDefined()
  })

  it('markAsCompleted rejects Karine habit slot before completion window opens', async () => {
    const trackingStartAt = Date.now() - 86_400_000
    const futureSlot = DateTime.now()
      .plus({ days: 2 })
      .startOf('day')
      .set({ hour: 8, minute: 0, second: 0, millisecond: 0 })
      .toMillis()
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'habit_root',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Daily habit',
          dueTime: futureSlot,
          habit: { trackingStartAt },
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'habit_root',
            exceptionOccurrences: [],
          },
        },
      ],
    })

    await expect(
      markAsCompletedHandler(ctx as any, {
        taskId: 'habit_root',
        occurrenceDueTime: futureSlot,
      }),
    ).rejects.toThrow('Habit slot completion window has not started')
  })

  it('markAsCompleted allows retroactive Done on a past missed Karine habit slot', async () => {
    const trackingStartAt = Date.UTC(2026, 0, 1, 0, 0, 0)
    const missedSlot = Date.UTC(2026, 0, 10, 8, 0, 0)
    const headDue = Date.UTC(2026, 0, 12, 8, 0, 0)
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'habit_root',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'completed',
          title: 'Daily habit',
          dueTime: Date.UTC(2026, 0, 1, 8, 0, 0),
          completedAt: Date.UTC(2026, 0, 1, 8, 0, 0),
          habit: { trackingStartAt },
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'habit_root',
            exceptionOccurrences: [],
          },
        },
        {
          _id: 'habit_head',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Daily habit',
          dueTime: headDue,
          habit: { trackingStartAt },
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'habit_root',
            previousTaskId: 'habit_root',
            exceptionOccurrences: [],
          },
        },
      ],
    })

    const result = await markAsCompletedHandler(ctx as any, {
      taskId: 'habit_head',
      occurrenceDueTime: missedSlot,
    })

    expect(result).toBeDefined()
    expect(result?.status).toBe('completed')
    const head = ctx._data.tasks.find((t: any) => t._id === 'habit_head')
    expect(head.recurrence.exceptionOccurrences).toContain(missedSlot)
  })
})

describe('Series head resolution for occurrence writes', () => {
  it('markAsCompleted advances live Series head when root is completed inactive', async () => {
    const anchor = Date.UTC(2026, 0, 10, 9, 0, 0)
    const nextAnchor = Date.UTC(2026, 0, 11, 9, 0, 0)
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'root_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'completed',
          title: 'Daily',
          dueTime: anchor,
          completedAt: Date.UTC(2026, 0, 10, 10, 0, 0),
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'root_1',
            endAt: Date.UTC(2026, 0, 10, 10, 0, 0),
          },
        },
        {
          _id: 'head_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Daily',
          dueTime: nextAnchor,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'root_1',
            previousTaskId: 'root_1',
          },
        },
      ],
    })

    const result = await markAsCompletedHandler(ctx as any, {
      taskId: 'root_1',
      occurrenceDueTime: nextAnchor,
    })

    expect(result?.status).toBe('active')
    const oldHead = ctx._data.tasks.find((t: any) => t._id === 'head_1')
    expect(oldHead?.status).toBe('completed')
    expect(result?._id).not.toBe('head_1')
  })

  it('markAsCompleted splits virtual task id to complete live Series head', async () => {
    const anchor = Date.UTC(2026, 0, 10, 9, 0, 0)
    const nextAnchor = Date.UTC(2026, 0, 11, 9, 0, 0)
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'root_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'completed',
          title: 'Daily',
          dueTime: anchor,
          completedAt: Date.UTC(2026, 0, 10, 10, 0, 0),
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'root_1',
            endAt: Date.UTC(2026, 0, 10, 10, 0, 0),
          },
        },
        {
          _id: 'head_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Daily',
          dueTime: nextAnchor,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'root_1',
            previousTaskId: 'root_1',
          },
        },
      ],
    })

    const result = await markAsCompletedHandler(ctx as any, {
      taskId: `root_1::${nextAnchor}`,
    })

    expect(result?.status).toBe('active')
    const oldHead = ctx._data.tasks.find((t: any) => t._id === 'head_1')
    expect(oldHead?.status).toBe('completed')
  })

  it('archiveAllNext archives pivot head, sets endAt, and archives later siblings', async () => {
    const pivot = Date.UTC(2026, 0, 15, 9, 0, 0)
    const future = Date.UTC(2026, 0, 16, 9, 0, 0)
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'root_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Daily',
          dueTime: pivot,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'root_1',
            exceptionOccurrences: [],
          },
        },
        {
          _id: 'future_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Daily',
          dueTime: future,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'root_1',
            previousTaskId: 'root_1',
          },
        },
      ],
    })

    await archiveForCurrentUserHandler(ctx as any, {
      taskId: 'root_1',
      occurrenceDueTime: pivot,
      archiveAllNext: true,
    })

    const root = ctx._data.tasks.find((t: any) => t._id === 'root_1')
    expect(root?.recurrence.endAt).toBe(pivot - 1)
    expect(root?.status).toBe('archived')
    const writeHead = ctx._data.tasks.find((t: any) => t._id === 'future_1')
    expect(writeHead?.recurrence.exceptionOccurrences).toContain(pivot)
    expect(writeHead?.status).toBe('archived')
  })

  it('markAsUncompleted routes occurrenceDueTime to materialized slot without deleting live head', async () => {
    const anchor = Date.UTC(2026, 0, 10, 9, 0, 0)
    const nextAnchor = Date.UTC(2026, 0, 11, 9, 0, 0)
    const pastSlot = Date.UTC(2026, 0, 9, 9, 0, 0)
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'root_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'completed',
          title: 'Daily',
          dueTime: anchor,
          completedAt: Date.UTC(2026, 0, 10, 10, 0, 0),
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'root_1',
            endAt: Date.UTC(2026, 0, 10, 10, 0, 0),
          },
        },
        {
          _id: 'head_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Daily',
          dueTime: nextAnchor,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'root_1',
            previousTaskId: 'root_1',
            exceptionOccurrences: [pastSlot],
          },
        },
        {
          _id: 'child_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'completed',
          title: 'Daily',
          dueTime: pastSlot,
          originalOccurrenceDueTime: pastSlot,
          completedAt: Date.UTC(2026, 0, 9, 10, 0, 0),
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: false,
            rootTaskId: 'root_1',
            previousTaskId: 'head_1',
          },
        },
      ],
    })

    await markAsUncompletedHandler(ctx as any, {
      taskId: 'root_1',
      occurrenceDueTime: pastSlot,
    })

    expect(ctx._data.tasks.find((t: any) => t._id === 'child_1')).toBeUndefined()
    expect(ctx._data.tasks.find((t: any) => t._id === 'head_1')?.status).toBe('active')
    expect(ctx._data.tasks.find((t: any) => t._id === 'head_1')?.recurrence.exceptionOccurrences).toEqual([])
    expect(ctx._data.tasks.find((t: any) => t._id === 'root_1')?.status).toBe('completed')

    const ctxVirtual = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: map(ctx._data.tasks, (t) => ({ ...t })),
    })
    ctxVirtual._data.tasks.push({
      _id: 'child_2',
      ownerId: 'user_1',
      teamId: 'team_a',
      status: 'completed',
      title: 'Daily',
      dueTime: pastSlot,
      originalOccurrenceDueTime: pastSlot,
      completedAt: Date.UTC(2026, 0, 9, 10, 0, 0),
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: false,
        rootTaskId: 'root_1',
        previousTaskId: 'head_1',
      },
    })
    ctxVirtual._data.tasks.find((t: any) => t._id === 'head_1')!.recurrence.exceptionOccurrences = [pastSlot]

    await markAsUncompletedHandler(ctxVirtual as any, {
      taskId: `root_1::${pastSlot}`,
    })

    expect(ctxVirtual._data.tasks.find((t: any) => t._id === 'child_2')).toBeUndefined()
    expect(ctxVirtual._data.tasks.find((t: any) => t._id === 'head_1')?.status).toBe('active')
  })

  it('deleteAllNext deletes pivot head, sets endAt, and deletes later siblings', async () => {
    const pivot = Date.UTC(2026, 0, 15, 9, 0, 0)
    const future = Date.UTC(2026, 0, 16, 9, 0, 0)
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [] }],
      tasks: [
        {
          _id: 'root_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Daily',
          dueTime: pivot,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'root_1',
            exceptionOccurrences: [],
          },
        },
        {
          _id: 'future_1',
          ownerId: 'user_1',
          teamId: 'team_a',
          status: 'active',
          title: 'Daily',
          dueTime: future,
          recurrence: {
            rrule: 'FREQ=DAILY',
            timezone: 'UTC',
            isActive: true,
            rootTaskId: 'root_1',
            previousTaskId: 'root_1',
          },
        },
      ],
    })

    await deleteForCurrentUserHandler(ctx as any, {
      taskId: 'root_1',
      occurrenceDueTime: pivot,
      deleteAllNext: true,
    })

    const root = ctx._data.tasks.find((t: any) => t._id === 'root_1')
    expect(root).toBeUndefined()
    const futureTask = ctx._data.tasks.find((t: any) => t._id === 'future_1')
    expect(futureTask).toBeUndefined()
    const rootRecurrenceRow = ctx._data.tasks.find(
      (t: any) => t.recurrence?.rootTaskId === 'root_1' && t._id === 'root_1',
    )
    expect(rootRecurrenceRow).toBeUndefined()
  })
})
