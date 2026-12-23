// @vitest-environment edge-runtime
import { convexTest } from 'convex-test'
import { map } from 'lodash'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import schema from './schema'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import {
  buildPlanningList,
  loadPlanningTasksForOwners,
  loadPlanningTasksForUser,
  type PlanningListFilters,
} from './lib/planningList'
import { listForBackendHandler } from './tasks'

const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts'])

const TZ = 'Africa/Tunis'
// 2026-11-23 15:00 in Tunis (UTC+1).
const NOW = Date.UTC(2026, 10, 23, 14, 0)
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
// 09:00 in Tunis, the daily Slot.
const TODAY_SLOT = Date.UTC(2026, 10, 23, 8, 0)
const TODAY_START = Date.UTC(2026, 10, 22, 23, 0)
const TOMORROW_START = TODAY_START + DAY

const ada = { subject: 'clerk_ada' }

const user = (clerkId: string, firstName: string) => ({
  clerkId,
  firstName,
  lastName: 'Test',
  email: `${firstName.toLowerCase()}@example.com`,
  isActive: true,
  isBlocked: false,
  isEmailValid: true,
  isAgreeingToTermsOfService: true,
})

/**
 * Ada's Org with two Lists: plain Tasks of every status, with and without due times, Karine-active, paused and
 * Google Series, a Series whose paused root heads it on a list of any status, a Task on no List, and Bob's Task
 * and Series rows placed on Ada's Work List. Bob's own List holds a Task Ada can't see.
 */
const setUp = async () => {
  const t = convexTest(schema, modules)
  const ids = await t.run(async (ctx) => {
    const adaId = await ctx.db.insert('users', user(ada.subject, 'Ada'))
    const bobId = await ctx.db.insert('users', user('clerk_bob', 'Bob'))
    const orgId = await ctx.db.insert('orgs', { name: 'Home', ownerIds: [adaId], isActive: true })
    const list = async (name: string, ownerId: Id<'users'>, isDeletable = true) => {
      const teamId = await ctx.db.insert('teams', {
        name,
        orgId,
        memberIds: [ownerId],
        ownerIds: [ownerId],
        isActive: true,
        isDeletable,
      })
      await ctx.db.insert('teamMemberLinks', { userId: ownerId, teamId })
      return teamId
    }
    const inboxId = await list('Inbox', adaId, false)
    const workId = await list('Work', adaId)
    const bobListId = await list('Bob', bobId)

    const task = (title: string, teamId: string, extra: Record<string, unknown> = {}) =>
      ctx.db.insert('tasks', { title, teamId, ownerId: adaId, priority: 'Neutral', status: 'active', ...extra })
    const series = (rrule: string, extra: Record<string, unknown> = {}) => ({
      rrule,
      timezone: TZ,
      isActive: true,
      ...extra,
    })

    await task('Late', inboxId, { dueTime: NOW - 2 * DAY })
    await task('Today', inboxId, { dueTime: TODAY_SLOT, priority: 'High' })
    await task('Today', workId, { dueTime: TODAY_SLOT, priority: 'High' })
    await task('Tomorrow', workId, { dueTime: NOW + DAY })
    await task('Someday', inboxId)
    await task('Done today', inboxId, { dueTime: NOW - HOUR, status: 'completed', completedAt: NOW - HOUR })
    await task('Done undated', workId, { status: 'completed', completedAt: NOW - DAY })
    await task('Old archive', inboxId, { dueTime: NOW - 30 * DAY, status: 'archived' })
    await task('Archived today', workId, { dueTime: TODAY_SLOT + HOUR, status: 'archived' })
    await task('No List', '', { dueTime: TODAY_SLOT + 2 * HOUR })

    // A weekly habit, done the last three Mondays.
    const gymId = await task('Gym', inboxId, {
      dueTime: TODAY_SLOT - 14 * DAY,
      recurrence: series('FREQ=WEEKLY'),
      tracking: { trackingIntervals: [{ startAt: TODAY_SLOT - 14 * DAY }] },
    })
    for (const weeksAgo of [2, 1, 0]) {
      const slot = TODAY_SLOT - weeksAgo * 7 * DAY
      await task('Gym', inboxId, {
        dueTime: slot,
        originalOccurrenceDueTime: slot,
        status: 'completed',
        completedAt: slot + HOUR,
        recurrence: series('FREQ=WEEKLY', { rootTaskId: gymId, isActive: false }),
      })
    }

    // A daily Series whose done root no longer recurs: a later active row heads the active list.
    const readRootId = await task('Read', workId, {
      dueTime: TODAY_SLOT - 14 * DAY,
      status: 'completed',
      completedAt: TODAY_SLOT - 14 * DAY + HOUR,
      recurrence: series('FREQ=DAILY', { isActive: false }),
    })
    await task('Read', workId, {
      dueTime: TODAY_SLOT - 3 * DAY + HOUR,
      recurrence: series('FREQ=DAILY', { rootTaskId: readRootId }),
    })

    // A daily Series whose done root still recurs: it heads the Series on a list of any status.
    const walkRootId = await task('Walk', inboxId, {
      dueTime: TODAY_SLOT - 10 * DAY,
      status: 'completed',
      completedAt: TODAY_SLOT - 10 * DAY + HOUR,
      recurrence: series('FREQ=DAILY'),
    })
    await task('Walk', inboxId, {
      dueTime: TODAY_SLOT - DAY,
      status: 'completed',
      completedAt: TODAY_SLOT - DAY + HOUR,
      recurrence: series('FREQ=DAILY', { rootTaskId: walkRootId, isActive: false }),
    })

    // A paused Series and a Google Series.
    await task('Paused', inboxId, { dueTime: TODAY_SLOT, recurrence: series('FREQ=DAILY', { isActive: false }) })
    await task('Standup', workId, {
      dueTime: TODAY_SLOT + HOUR,
      recurrence: series('FREQ=DAILY'),
      googleEvent: { eventId: 'standup', calendarId: 'work' },
    })

    // Bob's Tasks: one placed on Ada's Work List, a Series row placed there, and one Ada can't see.
    const bobTask = (title: string, extra: Record<string, unknown> = {}) =>
      ctx.db.insert('tasks', {
        title,
        teamId: bobListId,
        ownerId: bobId,
        priority: 'Neutral',
        status: 'active',
        ...extra,
      })
    const placedId = await bobTask('Placed', { dueTime: TODAY_SLOT + 3 * HOUR })
    const waterRootId = await bobTask('Water', {
      dueTime: TODAY_SLOT - 7 * DAY,
      recurrence: series('FREQ=DAILY'),
    })
    await bobTask('Water', {
      dueTime: TODAY_SLOT - 2 * DAY,
      status: 'completed',
      completedAt: TODAY_SLOT - 2 * DAY,
      recurrence: series('FREQ=DAILY', { rootTaskId: waterRootId, isActive: false }),
    })
    await bobTask('Hidden', { dueTime: TODAY_SLOT })
    // Bob's shared habit on Ada's Inbox, also placed on her Work List: the List row keeps its `publicToken`.
    const stretchId = await ctx.db.insert('tasks', {
      title: 'Stretch',
      teamId: inboxId,
      ownerId: bobId,
      priority: 'Neutral',
      status: 'active',
      dueTime: TODAY_SLOT - 5 * DAY,
      publicToken: 'stretch-link',
      recurrence: series('FREQ=DAILY'),
    })
    for (const taskId of [placedId, waterRootId, stretchId]) {
      await ctx.db.insert('taskMemberships', {
        taskId,
        userId: adaId,
        teamId: workId,
        grantedByUserId: bobId,
        grantedAt: NOW - DAY,
      })
    }

    return { adaId, orgId, inboxId, workId }
  })
  return { t, ...ids }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

const cases: { name: string; filters: PlanningListFilters }[] = [
  { name: 'any status', filters: {} },
  { name: 'active', filters: { status: 'active' } },
  { name: 'completed', filters: { status: 'completed' } },
  { name: 'archived', filters: { status: 'archived' } },
  { name: 'any status, due today', filters: { afterDueDate: TODAY_START, beforeDueDate: TOMORROW_START } },
  { name: 'any status, due before today', filters: { beforeDueDate: TODAY_START } },
  { name: 'any status, due from now on', filters: { afterDueDate: NOW } },
  { name: 'any status, due before now', filters: { beforeDueDate: NOW } },
  {
    name: 'any status, due this week, skipping the due filter',
    filters: { afterDueDate: TODAY_START, beforeDueDate: TODAY_START + 7 * DAY, skipDueDateFilter: true },
  },
  {
    name: 'any status, due today, High',
    filters: { afterDueDate: TODAY_START, beforeDueDate: TOMORROW_START, priorities: ['High'] },
  },
  { name: 'any status, due this week, titled', filters: { beforeDueDate: TODAY_START + 7 * DAY, title: 'walk' } },
  {
    name: 'any status, due today, done today',
    filters: { afterDueDate: TODAY_START, beforeDueDate: TOMORROW_START, completedAt: TODAY_START },
  },
  {
    name: 'active, due today',
    filters: { status: 'active', afterDueDate: TODAY_START, beforeDueDate: TOMORROW_START },
  },
]

describe('indexed planning loads', () => {
  it.each(cases)('builds the same $name list for a User as a load of every Task', async ({ filters }) => {
    const { t, adaId, inboxId, workId } = await setUp()
    await t.run(async (ctx) => {
      const params = { userId: adaId as string, teamIds: [inboxId as string, workId as string] }
      const everyTask = await loadPlanningTasksForUser(ctx, params)
      const narrowed = await loadPlanningTasksForUser(ctx, { ...params, filters })
      expect(buildPlanningList({ allTasks: narrowed, filters, nowMs: NOW })).toEqual(
        buildPlanningList({ allTasks: everyTask, filters, nowMs: NOW }),
      )
    })
  })

  it.each(cases)('builds the same $name list for MCP as a load of every Task', async ({ filters }) => {
    const { t, adaId, inboxId, workId } = await setUp()
    await t.run(async (ctx) => {
      for (const teamIds of [[workId as string, inboxId as string], undefined]) {
        const params = { ownerCandidates: [adaId as string], teamIds }
        const everyTask = await loadPlanningTasksForOwners(ctx, params)
        expect(await listForBackendHandler(ctx, { ownerId: adaId as string, teamIds, ...filters })).toEqual(
          buildPlanningList({ allTasks: everyTask, filters, nowMs: NOW }),
        )
      }
    })
  })

  it('reads only Tasks due in the range, and Series rows, for a list of any status', async () => {
    const { t, adaId, inboxId, workId } = await setUp()
    const loaded = await t.run(async (ctx) =>
      loadPlanningTasksForUser(ctx, {
        userId: adaId as string,
        teamIds: [inboxId as string, workId as string],
        filters: { afterDueDate: TODAY_START, beforeDueDate: TOMORROW_START },
      }),
    )
    const titles = map(loaded, 'title')
    for (const unread of ['Late', 'Tomorrow', 'Someday', 'Done undated', 'Old archive']) {
      expect(titles).not.toContain(unread)
    }
    for (const read of ['Today', 'Archived today', 'Gym', 'Read', 'Walk', 'Standup', 'Paused', 'Placed', 'Water']) {
      expect(titles).toContain(read)
    }
  })

  it('shows the due-today list of any status to the User', async () => {
    const { t, orgId } = await setUp()
    const list = await t.withIdentity(ada).query(api.tasks.listForCurrentUser, {
      orgId: orgId as Id<'orgs'>,
      timeZone: TZ,
      afterDueDate: TODAY_START,
      beforeDueDate: TOMORROW_START,
    })
    expect(map(list, (task) => `${task.title}|${task.status}|${task.dueTime}`)).toMatchInlineSnapshot(`
      [
        "Today|active|1795420800000",
        "Today|active|1795420800000",
        "Gym|completed|1795420800000",
        "Paused|active|1795420800000",
        "Read|active|1795420800000",
        "Stretch|active|1795420800000",
        "Water|active|1795420800000",
        "Archived today|archived|1795424400000",
        "Read|active|1795424400000",
        "Standup|active|1795424400000",
        "Placed|active|1795431600000",
        "Done today|completed|1795438800000",
      ]
    `)
  })
})
