// @vitest-environment edge-runtime
import { convexTest } from 'convex-test'
import { map, sortBy } from 'lodash'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import schema from './schema'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { buildPlanningList, loadPlanningTasksForUser, type PlanningListFilters } from './lib/planningList'

const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts'])

const TZ = 'Africa/Tunis'
// 2026-11-23 15:00 in Tunis (UTC+1).
const NOW = Date.UTC(2026, 10, 23, 14, 0)
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
// 09:00 in Tunis, the daily habit's Slot.
const TODAY_SLOT = Date.UTC(2026, 10, 23, 8, 0)

const owner = { subject: 'clerk_owner' }

/**
 * One User's Org with an Inbox: plain active, completed and archived Tasks, and two Karine-active Series whose
 * completed rows change what the active list shows.
 */
const setUp = async () => {
  const t = convexTest(schema, modules)
  const ids = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert('users', {
      clerkId: owner.subject,
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
      isActive: true,
      isBlocked: false,
      isEmailValid: true,
      isAgreeingToTermsOfService: true,
    })
    const orgId = await ctx.db.insert('orgs', { name: 'Home', ownerIds: [ownerId], isActive: true })
    const inboxId = await ctx.db.insert('teams', {
      name: 'Inbox',
      orgId,
      memberIds: [ownerId],
      ownerIds: [ownerId],
      isActive: true,
      isDeletable: false,
    })
    await ctx.db.insert('teamMemberLinks', { userId: ownerId, teamId: inboxId })
    const task = (title: string, extra: Record<string, unknown> = {}) =>
      ctx.db.insert('tasks', { title, teamId: inboxId, ownerId, priority: 'Neutral', status: 'active', ...extra })

    await task('Late', { dueTime: NOW - 2 * DAY })
    await task('Tomorrow', { dueTime: NOW + DAY })
    await task('Someday')
    const doneId = await task('Done today', { dueTime: NOW - HOUR, status: 'completed', completedAt: NOW - HOUR })
    await task('Old archive', { dueTime: NOW - 30 * DAY, status: 'archived' })

    const series = (rrule: string) => ({ rrule, timezone: TZ, isActive: true })
    const doneSlot = (title: string, rootTaskId: Id<'tasks'>, rrule: string, slot: number) =>
      task(title, {
        dueTime: slot,
        originalOccurrenceDueTime: slot,
        status: 'completed',
        completedAt: slot + HOUR,
        recurrence: { ...series(rrule), rootTaskId },
      })

    // A weekly habit on Mondays, done today: its open Slot is next week's.
    const gymId = await task('Gym', {
      dueTime: TODAY_SLOT - 14 * DAY,
      recurrence: series('FREQ=WEEKLY'),
      tracking: { trackingIntervals: [{ startAt: TODAY_SLOT - 14 * DAY }] },
    })
    for (const weeksAgo of [2, 1, 0]) await doneSlot('Gym', gymId, 'FREQ=WEEKLY', TODAY_SLOT - weeksAgo * 7 * DAY)

    // A daily Series whose root row is done: a later active row heads it, and the root still anchors its Slots.
    const readRootId = await task('Read', {
      dueTime: TODAY_SLOT - 14 * DAY,
      status: 'completed',
      completedAt: TODAY_SLOT - 14 * DAY + HOUR,
      recurrence: series('FREQ=DAILY'),
    })
    await task('Read', {
      dueTime: TODAY_SLOT - 3 * DAY + HOUR,
      recurrence: { ...series('FREQ=DAILY'), rootTaskId: readRootId },
    })

    return { ownerId, orgId, inboxId, doneId }
  })
  return { t, ...ids }
}

const summary = (tasks: { title?: string; status?: string; dueTime?: number }[]) =>
  sortBy(map(tasks, (task) => `${task.title}|${task.status}|${task.dueTime ?? '-'}`))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('planning list reads', () => {
  const cases: { name: string; filters: PlanningListFilters }[] = [
    { name: 'active', filters: { status: 'active' } },
    { name: 'active, Today', filters: { status: 'active', skipDueDateFilter: true } },
    { name: 'active, due before tomorrow', filters: { status: 'active', beforeDueDate: NOW + 10 * HOUR } },
    { name: 'completed', filters: { status: 'completed' } },
    { name: 'archived', filters: { status: 'archived' } },
    { name: 'any status', filters: {} },
  ]

  it.each(cases)('builds the same $name list as a load of every Task on the Lists', async ({ filters }) => {
    const { t, ownerId, inboxId } = await setUp()
    await t.run(async (ctx) => {
      const params = { userId: ownerId as string, teamIds: [inboxId as string] }
      const everyTask = await loadPlanningTasksForUser(ctx, params)
      const narrowed = await loadPlanningTasksForUser(ctx, { ...params, filters })
      expect(buildPlanningList({ allTasks: narrowed, filters, nowMs: NOW })).toEqual(
        buildPlanningList({ allTasks: everyTask, filters, nowMs: NOW }),
      )
    })
  })

  it('skips a done Task outside a Series on an active list but keeps the Series history', async () => {
    const { t, ownerId, inboxId, doneId } = await setUp()
    const loaded = await t.run(async (ctx) =>
      loadPlanningTasksForUser(ctx, {
        userId: ownerId as string,
        teamIds: [inboxId as string],
        filters: { status: 'active' },
      }),
    )
    expect(map(loaded, '_id')).not.toContain(doneId)
    expect(summary(loaded)).toEqual(
      summary([
        { title: 'Late', status: 'active', dueTime: NOW - 2 * DAY },
        { title: 'Tomorrow', status: 'active', dueTime: NOW + DAY },
        { title: 'Someday', status: 'active' },
        { title: 'Gym', status: 'active', dueTime: TODAY_SLOT - 14 * DAY },
        ...map([2, 1, 0], (weeksAgo) => ({
          title: 'Gym',
          status: 'completed',
          dueTime: TODAY_SLOT - weeksAgo * 7 * DAY,
        })),
        { title: 'Read', status: 'completed', dueTime: TODAY_SLOT - 14 * DAY },
        { title: 'Read', status: 'active', dueTime: TODAY_SLOT - 3 * DAY + HOUR },
      ]),
    )
  })

  it('shows each Series from its open Slot on the active list', async () => {
    const { t, orgId } = await setUp()
    const list = await t
      .withIdentity(owner)
      .query(api.tasks.listForCurrentUser, { orgId: orgId as Id<'orgs'>, status: 'active', timeZone: TZ })
    expect(summary(list)).toEqual(
      summary([
        { title: 'Late', status: 'active', dueTime: NOW - 2 * DAY },
        { title: 'Tomorrow', status: 'active', dueTime: NOW + DAY },
        { title: 'Someday', status: 'active' },
        { title: 'Gym', status: 'active', dueTime: TODAY_SLOT },
        { title: 'Read', status: 'active', dueTime: TODAY_SLOT },
        ...map([0, 1, 2, 3, 4, 5, 6], (day) => ({
          title: 'Read',
          status: 'active',
          dueTime: TODAY_SLOT + day * DAY + HOUR,
        })),
      ]),
    )
  })

  it('answers as of the asOfMs the client sends, not the server clock', async () => {
    const { t, orgId } = await setUp()
    const args = { orgId: orgId as Id<'orgs'>, status: 'active', timeZone: TZ }
    const asOfNow = await t.withIdentity(owner).query(api.tasks.listForCurrentUser, args)
    vi.setSystemTime(NOW + 3 * DAY)
    const asOfSent = await t.withIdentity(owner).query(api.tasks.listForCurrentUser, { ...args, asOfMs: NOW })
    expect(asOfSent).toEqual(asOfNow)
    expect(await t.withIdentity(owner).query(api.tasks.listForCurrentUser, args)).not.toEqual(asOfNow)
  })
})
