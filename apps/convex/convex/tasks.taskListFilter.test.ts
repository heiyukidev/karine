// @vitest-environment edge-runtime
import { convexTest } from 'convex-test'
import { map, sortBy } from 'lodash'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import schema from './schema'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'

const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts'])

const TZ = 'Africa/Tunis'
// 2026-11-23 15:00 in Tunis (UTC+1).
const NOW = Date.UTC(2026, 10, 23, 14, 0)
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

const userRow = (clerkId: string) => ({
  clerkId,
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: `${clerkId}@example.com`,
  isActive: true,
  isBlocked: false,
  isEmailValid: true,
  isAgreeingToTermsOfService: true,
})

const owner = { subject: 'clerk_owner' }
const guest = { subject: 'clerk_guest' }

/**
 * An Org owned by one User, with its Inbox List and a shared List that a second User (the guest) joined.
 * Tasks: one Late, one due today, one tomorrow, one with no due date, one completed today, one on the shared List.
 */
const setUp = async () => {
  const t = convexTest(schema, modules)
  const ids = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert('users', userRow(owner.subject))
    const guestId = await ctx.db.insert('users', userRow(guest.subject))
    const orgId = await ctx.db.insert('orgs', { name: 'Home', ownerIds: [ownerId], isActive: true })
    const team = (name: string, isDeletable: boolean, memberIds: string[]) =>
      ctx.db.insert('teams', { name, orgId, memberIds, ownerIds: [ownerId], isActive: true, isDeletable })
    const inboxId = await team('Inbox', false, [ownerId])
    const sharedId = await team('Groceries', true, [ownerId, guestId])
    for (const [teamId, userIds] of [
      [inboxId, [ownerId]],
      [sharedId, [ownerId, guestId]],
    ] as const) {
      for (const userId of userIds) await ctx.db.insert('teamMemberLinks', { userId, teamId })
    }
    const task = (title: string, teamId: Id<'teams'>, extra: { dueTime?: number; status?: string } = {}) =>
      ctx.db.insert('tasks', {
        title,
        teamId,
        ownerId,
        priority: 'Neutral',
        status: extra.status ?? 'active',
        ...(extra.dueTime !== undefined ? { dueTime: extra.dueTime } : {}),
      })
    await task('Late', inboxId, { dueTime: NOW - 2 * DAY })
    await task('Today', inboxId, { dueTime: NOW + HOUR })
    await task('Tomorrow', inboxId, { dueTime: NOW + DAY })
    await task('Someday', inboxId)
    await task('Done today', inboxId, { dueTime: NOW - HOUR, status: 'completed' })
    await task('Milk', sharedId, { dueTime: NOW })
    return { orgId, inboxId, sharedId }
  })
  return { t, ...ids }
}

const titles = (tasks: { title?: string }[]) => sortBy(map(tasks, 'title'))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

// The start of tomorrow in Tunis: 2026-11-24 00:00 (UTC+1).
const START_OF_TOMORROW = Date.UTC(2026, 10, 23, 23, 0)

describe('tasks.listForCurrentUser with a filter', () => {
  it('reads Today as due today and Late Tasks', async () => {
    const { t, orgId } = await setUp()

    const tasks = await t.withIdentity(owner).query(api.tasks.listForCurrentUser, {
      orgId,
      status: 'active',
      beforeDueDate: START_OF_TOMORROW,
      timeZone: TZ,
    })

    expect(titles(tasks)).toEqual(['Late', 'Milk', 'Today'])
  })

  it('reads several Tags as all of them, and a deleted or unseen Tag as matching nothing', async () => {
    const { t, orgId, inboxId } = await setUp()
    const { home, work, gone, foreign } = await t.run(async (ctx) => {
      const ownerId = (await ctx.db.query('users').first())!._id
      const tag = (title: string, teamId: string, status = 'active') =>
        ctx.db.insert('tags', { title, color: '#000', status, ownerId, teamId })
      const otherOrgId = await ctx.db.insert('orgs', { name: 'Other', ownerIds: [], isActive: true })
      const otherTeamId = await ctx.db.insert('teams', {
        name: 'Theirs',
        orgId: otherOrgId,
        memberIds: [],
        ownerIds: [],
        isActive: true,
        isDeletable: true,
      })
      const ids = {
        home: await tag('home', inboxId),
        work: await tag('work', inboxId),
        gone: await tag('old', inboxId, 'deleted'),
        foreign: await tag('theirs', otherTeamId),
      }
      const tagged = (title: string, tagIds: string[]) =>
        ctx.db.insert('tasks', { title, teamId: inboxId, ownerId, priority: 'Neutral', status: 'active', tagIds })
      await tagged('Both', [ids.home, ids.work])
      await tagged('Home only', [ids.home])
      await tagged('Home and old', [ids.home, ids.gone, ids.foreign])
      return ids
    })
    const read = (tagIds: string[], allTags?: boolean) =>
      t.withIdentity(owner).query(api.tasks.listForCurrentUser, { orgId, status: 'active', tagIds, allTags })

    expect(titles(await read([home, work], true))).toEqual(['Both'])
    expect(titles(await read([home, work]))).toEqual(['Both', 'Home and old', 'Home only'])
    expect(await read([home, gone], true)).toEqual([])
    expect(await read([gone], true)).toEqual([])
    expect(await read([home, foreign], true)).toEqual([])
    expect(await read([home, 'not-an-id'], true)).toEqual([])
  })

  it('gives a Task shared from a List the User isn’t on their own My Done', async () => {
    const { t, orgId, sharedId } = await setUp()
    await t.run(async (ctx) => {
      const [ownerUser, guestUser] = await ctx.db.query('users').collect()
      const privateId = await ctx.db.insert('teams', {
        name: 'Private',
        orgId,
        memberIds: [ownerUser._id],
        ownerIds: [ownerUser._id],
        isActive: true,
        isDeletable: true,
      })
      const taskId = await ctx.db.insert('tasks', {
        title: 'Sign form',
        teamId: privateId,
        ownerId: ownerUser._id,
        priority: 'Neutral',
        status: 'active',
      })
      await ctx.db.insert('taskMemberships', {
        taskId,
        userId: guestUser._id,
        teamId: sharedId,
        grantedByUserId: ownerUser._id,
        grantedAt: NOW,
      })
    })

    const guestRows = await t
      .withIdentity(guest)
      .query(api.tasks.listForCurrentUser, { orgId, status: 'active', teamIds: [sharedId] })
    expect(map(guestRows, (row) => [row.title, (row as { myDone?: boolean }).myDone])).toEqual(
      expect.arrayContaining([
        ['Sign form', false],
        ['Milk', undefined],
      ]),
    )
  })

  it('locks Done on a repeat shared from a List the User isn’t on, its occurrences included', async () => {
    const { t, orgId, sharedId } = await setUp()
    await t.run(async (ctx) => {
      const [ownerUser, guestUser] = await ctx.db.query('users').collect()
      const privateId = await ctx.db.insert('teams', {
        name: 'Private',
        orgId,
        memberIds: [ownerUser._id],
        ownerIds: [ownerUser._id],
        isActive: true,
        isDeletable: true,
      })
      const rootId = await ctx.db.insert('tasks', {
        title: 'Water plants',
        teamId: privateId,
        ownerId: ownerUser._id,
        priority: 'Neutral',
        status: 'active',
        dueTime: NOW - 3 * DAY + HOUR,
        endTime: NOW - 3 * DAY + 2 * HOUR,
        recurrence: { rrule: 'FREQ=DAILY', timezone: TZ, isActive: true },
      })
      await ctx.db.patch(rootId, {
        recurrence: { rrule: 'FREQ=DAILY', timezone: TZ, isActive: true, rootTaskId: rootId },
      })
      await ctx.db.insert('taskMemberships', {
        taskId: rootId,
        userId: guestUser._id,
        teamId: sharedId,
        grantedByUserId: ownerUser._id,
        grantedAt: NOW,
      })
    })

    const guestRows = await t.withIdentity(guest).query(api.tasks.listForCurrentUser, {
      orgId,
      status: 'active',
      teamIds: [sharedId],
      beforeDueDate: START_OF_TOMORROW,
      timeZone: TZ,
    })
    const repeats = map(
      guestRows.filter((row) => row.title === 'Water plants'),
      (row) => row as { myDone?: boolean; doneLocked?: boolean },
    )
    expect(repeats.length).toBeGreaterThan(0)
    expect(map(repeats, (row) => [row.doneLocked, row.myDone])).toEqual(map(repeats, () => [true, undefined]))
    const milk = guestRows.find((row) => row.title === 'Milk') as { doneLocked?: boolean }
    expect(milk.doneLocked).toBeUndefined()
  })
})

describe('tasks.listForCurrentUser with a Today filter far from UTC', () => {
  const TOKYO = 'Asia/Tokyo'
  // 2026-11-23 10:00 in Tokyo (UTC+9): 01:00 UTC, so UTC midnight is 09:00 Tokyo.
  const TOKYO_NOW = Date.UTC(2026, 10, 23, 1, 0)
  // Every day at 08:00 Tokyo, which falls before UTC midnight.
  const EIGHT_AM_TOKYO = Date.UTC(2026, 10, 22, 23, 0)

  it('shows today’s 08:00 repeat, expanding repeats from the User’s midnight', async () => {
    vi.setSystemTime(TOKYO_NOW)
    const t = convexTest(schema, modules)
    const orgId = await t.run(async (ctx) => {
      const ownerId = await ctx.db.insert('users', userRow(owner.subject))
      const orgId = await ctx.db.insert('orgs', { name: 'Home', ownerIds: [ownerId], isActive: true })
      const teamId = await ctx.db.insert('teams', {
        name: 'Inbox',
        orgId,
        memberIds: [ownerId],
        ownerIds: [ownerId],
        isActive: true,
        isDeletable: false,
      })
      await ctx.db.insert('teamMemberLinks', { userId: ownerId, teamId })
      const rootId = await ctx.db.insert('tasks', {
        title: 'Stretch',
        teamId,
        ownerId,
        priority: 'Neutral',
        status: 'active',
        dueTime: EIGHT_AM_TOKYO - 3 * DAY,
        endTime: EIGHT_AM_TOKYO - 3 * DAY + HOUR,
        recurrence: { rrule: 'FREQ=DAILY', timezone: TOKYO, isActive: true },
      })
      await ctx.db.patch(rootId, {
        recurrence: { rrule: 'FREQ=DAILY', timezone: TOKYO, isActive: true, rootTaskId: rootId },
      })
      return orgId
    })

    const tasks = await t.withIdentity(owner).query(api.tasks.listForCurrentUser, {
      orgId,
      status: 'active',
      // The start of tomorrow in Tokyo: 2026-11-24 00:00 (UTC+9).
      beforeDueDate: Date.UTC(2026, 10, 23, 15, 0),
      timeZone: TOKYO,
    })

    expect(map(tasks, 'dueTime')).toContain(EIGHT_AM_TOKYO)
  })
})
