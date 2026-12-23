// @vitest-environment edge-runtime
import { convexTest } from 'convex-test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import schema from './schema'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { assertTaskInScope, toolScopeRefusalMessage, type ToolScope } from './lib/toolScope'

const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts'])

/**
 * Tuesday 6 January 2026, 09:00 in Paris: after the Series' 5 January slot, before the 6 January one. Peeling the
 * daily Series puts its live head on the slot after now, so the clock picks the head slot. Pinned here, the head is
 * today's 10:00 slot, whose window has opened; at the wall clock it was tomorrow's after 10:00, which no write may
 * complete yet. Only Date is faked, so convex-test's scheduled functions still run on real timers.
 */
const NOW = Date.UTC(2026, 0, 6, 8)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

const insertUser = (clerkId: string) => ({
  clerkId,
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: `${clerkId}@example.com`,
  isActive: true,
  isBlocked: false,
  isEmailValid: true,
  isAgreeingToTermsOfService: true,
})

/** Ada belongs to Inbox and Work; Grace's List is out of Ada's reach. Each List holds one open Task. */
const setUp = async () => {
  const t = convexTest(schema, modules)
  const { userId, orgId, inboxId, workId, graceListId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert('users', insertUser('ada'))
    const graceId = await ctx.db.insert('users', insertUser('grace'))
    const orgId = await ctx.db.insert('orgs', { name: 'Home', ownerIds: [userId], isActive: true })
    const graceOrgId = await ctx.db.insert('orgs', { name: 'Grace', ownerIds: [graceId], isActive: true })
    const list = (name: string, owner: Id<'users'>, org: Id<'orgs'>) =>
      ctx.db.insert('teams', {
        name,
        orgId: org,
        ownerIds: [owner],
        memberIds: [owner],
        isActive: true,
        isDeletable: true,
      })
    return {
      userId,
      orgId: orgId as string,
      inboxId: await list('Inbox', userId, orgId),
      workId: await list('Work', userId, orgId),
      graceListId: await list('Grace', graceId, graceOrgId),
    }
  })
  const createTask = async (clerkId: string, teamId: string) =>
    (await t.withIdentity({ subject: clerkId }).mutation(api.tasks.createForCurrentUser, { title: 'Water', teamId }))!
      ._id as string
  const tasks = {
    inbox: await createTask('ada', inboxId),
    work: await createTask('ada', workId),
    grace: await createTask('grace', graceListId),
  }
  /** A tool call scoped to Ada's Inbox. */
  const inboxScope: ToolScope = { teamIds: [inboxId, workId], scopedTeamId: inboxId }
  const status = async (taskId: string) => await t.run(async (ctx) => (await ctx.db.get(taskId as Id<'tasks'>))?.status)
  return { t, userId, orgId, inboxId, workId, graceListId, tasks, inboxScope, status }
}

/** The refusal a write answers with, or undefined when it went through. */
const refusal = async (write: Promise<unknown>): Promise<string | undefined> => {
  try {
    await write
    return undefined
  } catch (error) {
    return toolScopeRefusalMessage(error) ?? `not a scope refusal: ${String(error)}`
  }
}

describe('tool scope inside the *ForUser writes', () => {
  it('refuses a Task on another of the User Lists when the turn is scoped, and writes nothing', async () => {
    const { t, userId, tasks, inboxScope, status } = await setUp()

    const refused = await refusal(
      t.mutation(internal.tasks.markAsCompletedForUser, { userId, taskId: tasks.work, scope: inboxScope }),
    )

    expect(refused).toBe('Access denied for this team')
    expect(await status(tasks.work)).not.toBe('completed')
  })

  it("refuses another User's Task as Access denied", async () => {
    const { t, userId, tasks, inboxScope, status } = await setUp()

    expect(
      await refusal(t.mutation(internal.tasks.archiveForUser, { userId, taskId: tasks.grace, scope: inboxScope })),
    ).toBe('Access denied')
    expect(await status(tasks.grace)).not.toBe('archived')
  })

  it('refuses a Task that does not exist as Task not found', async () => {
    const { t, userId, tasks, inboxScope } = await setUp()
    await t.run(async (ctx) => ctx.db.delete(tasks.inbox as Id<'tasks'>))

    expect(
      await refusal(t.mutation(internal.tasks.uncompleteForUser, { userId, taskId: tasks.inbox, scope: inboxScope })),
    ).toBe('Task not found')
  })

  it('checks a Series slot id against its Series', async () => {
    const { t, tasks, inboxScope } = await setUp()
    const check = (taskId: string) => t.run(async (ctx) => assertTaskInScope(ctx, inboxScope, taskId))

    expect(await refusal(check(`${tasks.work}::1700000000000`))).toBe('Access denied for this team')
    expect(await refusal(check(`${tasks.inbox}::1700000000000`))).toBeUndefined()
  })

  it('lets an org-wide turn write on any of the User Lists', async () => {
    const { t, userId, inboxId, workId, tasks, status } = await setUp()

    await t.mutation(internal.tasks.markAsCompletedForUser, {
      userId,
      taskId: tasks.work,
      scope: { teamIds: [inboxId, workId] },
    })

    expect(await status(tasks.work)).toBe('completed')
  })

  it('keeps a write without a scope on its own authz', async () => {
    const { t, userId, tasks, status } = await setUp()

    await t.mutation(internal.tasks.markAsCompletedForUser, { userId, taskId: tasks.work })

    expect(await status(tasks.work)).toBe('completed')
  })

  it('refuses a move or a create onto a List outside the scope', async () => {
    const { t, userId, workId, tasks, inboxScope, inboxId } = await setUp()

    expect(
      await refusal(
        t.mutation(internal.tasks.updateForUser, { userId, taskId: tasks.inbox, teamId: workId, scope: inboxScope }),
      ),
    ).toBe('Access denied for this team')
    expect(await t.run(async (ctx) => (await ctx.db.get(tasks.inbox as Id<'tasks'>))?.teamId)).toBe(inboxId)
    expect(
      await refusal(
        t.mutation(internal.tasks.createForUser, { userId, title: 'Nope', teamId: workId, scope: inboxScope }),
      ),
    ).toBe('Access denied for this team')
  })

  it('refuses a share and an unshare on a List outside the scope, and shares nothing', async () => {
    const { t, userId, tasks, inboxScope } = await setUp()
    const contactId = await t.run(async (ctx) =>
      ctx.db.insert('contacts', {
        inviterUserId: userId,
        inviteeEmail: 'grace@example.com',
        inviteeEmailNormalized: 'grace@example.com',
        status: 'accepted',
        inviteTokenHash: 'hash',
        createdAt: 0,
      }),
    )
    const memberships = () => t.run(async (ctx) => (await ctx.db.query('taskMemberships').collect()).length)
    const before = await memberships()

    expect(
      await refusal(
        t.mutation(internal.taskSharing.shareToContactForUser, {
          userId,
          taskId: tasks.work,
          contactId,
          scope: inboxScope,
        }),
      ),
    ).toBe('Access denied for this team')
    expect(
      await refusal(
        t.mutation(internal.taskSharing.unshareFromContactForUser, {
          userId,
          taskId: tasks.work,
          contactId,
          scope: inboxScope,
        }),
      ),
    ).toBe('Access denied for this team')
    expect(await memberships()).toBe(before)
  })

  it('refuses a my-Done toggle, a Catch Up decision and a Tag on a List outside the scope', async () => {
    const { t, userId, workId, tasks, inboxScope } = await setUp()
    const tag = await t.mutation(internal.tags.createForUser, { userId, teamId: workId, title: 'home', color: '#000' })
    if (!tag) throw new Error('expected the tag')

    expect(
      await refusal(
        t.mutation(internal.taskSharing.toggleMyDoneForUser, {
          userId,
          taskId: tasks.work,
          myDone: true,
          scope: inboxScope,
        }),
      ),
    ).toBe('Access denied for this team')
    expect(
      await refusal(
        t.mutation(internal.catchUp.applyCatchUpDecisionForUser, {
          userId,
          orgId: 'org',
          decision: 'done',
          taskId: tasks.work,
          timezone: 'Europe/Paris',
          scope: inboxScope,
        }),
      ),
    ).toBe('Access denied for this team')
    expect(await refusal(t.mutation(internal.tags.archiveForUser, { userId, tagId: tag._id, scope: inboxScope }))).toBe(
      'Access denied for this team',
    )
    expect(
      await refusal(
        t.mutation(internal.teams.renameForUser, { userId, teamId: workId, name: 'Job', scope: inboxScope }),
      ),
    ).toBe('Access denied for this team')
  })
})

/**
 * Ada's daily Series on Inbox, peeled by a Complete (the root stays on Inbox, completed) whose live head was then
 * moved to Work. A write on the root id writes the head, so an Inbox-scoped turn must not reach it.
 */
const setUpMovedSeries = async () => {
  const base = await setUp()
  const { t, userId, workId, tasks } = base
  const rootId = tasks.inbox
  await t.mutation(internal.tasks.updateForUser, {
    userId,
    taskId: rootId,
    dueTime: Date.UTC(2026, 0, 5, 9),
    recurrence: { rrule: 'FREQ=DAILY', timezone: 'Europe/Paris', isActive: true },
  })
  await t.mutation(internal.tasks.markAsCompletedForUser, { userId, taskId: rootId })
  const head = await t.run(async (ctx) =>
    (await ctx.db.query('tasks').collect()).find(
      (row) => row.recurrence?.rootTaskId === rootId && row._id !== rootId && row.status === 'active',
    ),
  )
  if (!head) throw new Error('expected a peeled live head')
  await t.mutation(internal.tasks.updateForUser, { userId, taskId: head._id, teamId: workId })
  const snapshot = () => t.run(async (ctx) => await ctx.db.query('tasks').collect())
  return { ...base, rootId, headId: head._id as string, headSlot: head.dueTime!, snapshot }
}

describe('tool scope on a Series whose live head left the List', () => {
  it('has the root on the scoped List and the head on another', async () => {
    const { t, rootId, headId, inboxId, workId } = await setUpMovedSeries()
    const teamOf = (id: string) => t.run(async (ctx) => (await ctx.db.get(id as Id<'tasks'>))?.teamId)

    expect(await teamOf(rootId)).toBe(inboxId)
    expect(await teamOf(headId)).toBe(workId)
  })

  it("puts the live head on today's slot, whose window has opened", async () => {
    const { headSlot } = await setUpMovedSeries()

    expect(headSlot).toBe(Date.UTC(2026, 0, 6, 9))
  })

  const writes: [string, (s: Awaited<ReturnType<typeof setUpMovedSeries>>) => Promise<unknown>][] = [
    [
      'update',
      ({ t, userId, rootId, inboxScope }) =>
        t.mutation(internal.tasks.updateForUser, { userId, taskId: rootId, title: 'Renamed', scope: inboxScope }),
    ],
    [
      'complete by root id',
      ({ t, userId, rootId, inboxScope }) =>
        t.mutation(internal.tasks.markAsCompletedForUser, { userId, taskId: rootId, scope: inboxScope }),
    ],
    [
      'complete by root::slot',
      ({ t, userId, rootId, headSlot, inboxScope }) =>
        t.mutation(internal.tasks.markAsCompletedForUser, {
          userId,
          taskId: `${rootId}::${headSlot}`,
          scope: inboxScope,
        }),
    ],
    [
      'complete by root and occurrenceDueTime',
      ({ t, userId, rootId, headSlot, inboxScope }) =>
        t.mutation(internal.tasks.markAsCompletedForUser, {
          userId,
          taskId: rootId,
          occurrenceDueTime: headSlot,
          scope: inboxScope,
        }),
    ],
    [
      'delete',
      ({ t, userId, rootId, inboxScope }) =>
        t.mutation(internal.tasks.archiveForUser, { userId, taskId: rootId, scope: inboxScope }),
    ],
    [
      'hard delete',
      ({ t, userId, rootId, inboxScope }) =>
        t.mutation(internal.tasks.deleteForUser, { userId, taskId: rootId, scope: inboxScope }),
    ],
    [
      'skip',
      ({ t, userId, rootId, headSlot, inboxScope }) =>
        t.mutation(internal.tasks.skipOccurrenceForUser, {
          userId,
          taskId: `${rootId}::${headSlot}`,
          scope: inboxScope,
        }),
    ],
    [
      'pause',
      ({ t, userId, rootId, inboxScope }) =>
        t.mutation(internal.tasks.pauseSeriesForUser, { userId, taskId: rootId, scope: inboxScope }),
    ],
    [
      're-enable',
      ({ t, userId, rootId, inboxScope }) =>
        t.mutation(internal.tasks.reenableSeriesForUser, { userId, taskId: rootId, scope: inboxScope }),
    ],
    [
      'Catch Up decision',
      ({ t, userId, rootId, inboxScope }) =>
        t.mutation(internal.catchUp.applyCatchUpDecisionForUser, {
          userId,
          orgId: 'org',
          decision: 'done',
          taskId: rootId,
          timezone: 'Europe/Paris',
          scope: inboxScope,
        }),
    ],
  ]

  it.each(writes)('refuses a scoped %s on the root, and writes nothing', async (_name, write) => {
    const series = await setUpMovedSeries()
    const before = await series.snapshot()

    expect(await refusal(write(series))).toBe('Access denied for this team')
    expect(await series.snapshot()).toEqual(before)
  })

  it('lets an org-wide turn update the root, which writes the moved head', async () => {
    const { t, userId, rootId, headId, inboxId, workId } = await setUpMovedSeries()

    await t.mutation(internal.tasks.updateForUser, {
      userId,
      taskId: rootId,
      title: 'Renamed',
      scope: { teamIds: [inboxId, workId] },
    })

    expect(await t.run(async (ctx) => (await ctx.db.get(headId as Id<'tasks'>))?.title)).toBe('Renamed')
  })
})

type MovedSeries = Awaited<ReturnType<typeof setUpMovedSeries>>

/**
 * A Series-wide write may touch every member, so a scoped turn writes a Series only when every member is in scope.
 * Each case: an unscoped setup, then the write under `scope`. The head is on Work and the completed root on Inbox,
 * so Work alone does not cover the Series.
 */
const seriesWideWrites: [
  string,
  (s: MovedSeries) => Promise<unknown>,
  (s: MovedSeries, scope: ToolScope) => Promise<unknown>,
][] = [
  [
    'hard delete by head id',
    async () => undefined,
    ({ t, userId, headId }, scope) => t.mutation(internal.tasks.deleteForUser, { userId, taskId: headId, scope }),
  ],
  [
    'delete of a paused Series by head id',
    ({ t, userId, headId }) => t.mutation(internal.tasks.pauseSeriesForUser, { userId, taskId: headId }),
    ({ t, userId, headId }, scope) => t.mutation(internal.tasks.archiveForUser, { userId, taskId: headId, scope }),
  ],
  [
    'unarchive by head id',
    ({ t, userId, headId }) => t.mutation(internal.tasks.archiveForUser, { userId, taskId: headId }),
    ({ t, userId, headId }, scope) => t.mutation(internal.tasks.unarchiveForUser, { userId, taskId: headId, scope }),
  ],
  [
    'pause by head id',
    async () => undefined,
    ({ t, userId, headId }, scope) => t.mutation(internal.tasks.pauseSeriesForUser, { userId, taskId: headId, scope }),
  ],
  [
    're-enable by head id',
    ({ t, userId, headId }) => t.mutation(internal.tasks.pauseSeriesForUser, { userId, taskId: headId }),
    ({ t, userId, headId }, scope) =>
      t.mutation(internal.tasks.reenableSeriesForUser, { userId, taskId: headId, scope }),
  ],
  [
    'slot complete by head::slot',
    async () => undefined,
    ({ t, userId, headId, headSlot }, scope) =>
      t.mutation(internal.tasks.markAsCompletedForUser, { userId, taskId: `${headId}::${headSlot}`, scope }),
  ],
]

describe('tool scope on a Series with members on several Lists', () => {
  // Before 09:00 in Paris, so the live head's slot is today's and its completion window has started.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 28, 6) })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it.each(seriesWideWrites)('refuses a Work-scoped %s, and writes nothing', async (_name, prepare, write) => {
    const series = await setUpMovedSeries()
    await prepare(series)
    const before = await series.snapshot()

    const workScope: ToolScope = { teamIds: [series.inboxId, series.workId], scopedTeamId: series.workId }
    expect(await refusal(write(series, workScope))).toBe('Access denied for this team')
    expect(await series.snapshot()).toEqual(before)
  })

  it.each(seriesWideWrites)('lets an org-wide %s through', async (_name, prepare, write) => {
    const series = await setUpMovedSeries()
    await prepare(series)
    const before = await series.snapshot()

    expect(await refusal(write(series, { teamIds: [series.inboxId, series.workId] }))).toBeUndefined()
    expect(await series.snapshot()).not.toEqual(before)
  })

  const reviewDecision = (series: MovedSeries, decision: 'done' | 'archive', scope: ToolScope) =>
    series.t.mutation(internal.review.applyReviewDecisionForUser, {
      userId: series.userId,
      orgId: series.orgId,
      kind: 'startTheDay',
      decision,
      taskId: series.rootId,
      timezone: 'Europe/Paris',
      scope,
    })

  it.each(['done', 'archive'] as const)(
    'refuses an Inbox-scoped Review %s on the root, which writes the moved head',
    async (decision) => {
      const series = await setUpMovedSeries()
      const before = await series.snapshot()

      expect(await refusal(reviewDecision(series, decision, series.inboxScope))).toBe('Access denied for this team')
      expect(await series.snapshot()).toEqual(before)
    },
  )

  it('refuses a Review date move on a Series card in plain words, and writes nothing', async () => {
    const series = await setUpMovedSeries()
    const before = await series.snapshot()

    await expect(
      series.t.mutation(internal.review.applyReviewDecisionForUser, {
        userId: series.userId,
        orgId: series.orgId,
        kind: 'closeOut',
        decision: 'tomorrow',
        taskId: series.rootId,
        timezone: 'Europe/Paris',
        scope: { teamIds: [series.inboxId, series.workId] },
      }),
    ).rejects.toThrow('A Series card takes done, not tomorrow.')
    expect(await series.snapshot()).toEqual(before)
  })

  it.each(['done', 'archive'] as const)('lets an org-wide Review %s on the root through', async (decision) => {
    const series = await setUpMovedSeries()
    const before = await series.snapshot()

    expect(
      await refusal(reviewDecision(series, decision, { teamIds: [series.inboxId, series.workId] })),
    ).toBeUndefined()
    expect(await series.snapshot()).not.toEqual(before)
  })
})

/**
 * Grace's late Task on her List, shared with Ada and placed on Ada's Inbox. A teammate's decision that writes only
 * Ada's rows needs no List check; Today rewrites Grace's Task, so it must find the Task in scope.
 */
const setUpLateSharedTask = async () => {
  const base = await setUp()
  const { t, userId, inboxId, tasks } = base
  const lateDueTime = Date.now() - 3 * 24 * 60 * 60 * 1000
  await t.run(async (ctx) => {
    const task = (await ctx.db.get(tasks.grace as Id<'tasks'>))!
    await ctx.db.patch(task._id, { dueTime: lateDueTime })
    await ctx.db.insert('taskMemberships', {
      taskId: task._id,
      userId: userId as string,
      teamId: inboxId as string,
      grantedByUserId: task.ownerId,
      grantedAt: 0,
      source: 'direct',
    })
  })
  const graceTask = () => t.run(async (ctx) => await ctx.db.get(tasks.grace as Id<'tasks'>))
  const decide = (decision: 'today' | 'done' | 'delay' | 'keep') =>
    t.mutation(internal.review.applyReviewDecisionForUser, {
      userId,
      orgId: base.orgId,
      // Start the day offers a teammate today, delay and done; Close out offers keep.
      kind: decision === 'keep' ? 'closeOut' : 'startTheDay',
      decision,
      taskId: tasks.grace,
      timezone: 'Europe/Paris',
      scope: base.inboxScope,
    })
  return { ...base, graceTask, decide }
}

describe("tool scope on a teammate's late shared Task", () => {
  it('refuses an Inbox-scoped Today, which moves the Task on its Owner List, and writes nothing', async () => {
    const { graceTask, decide } = await setUpLateSharedTask()
    const before = await graceTask()

    expect(await refusal(decide('today'))).toBe('Access denied')
    expect(await graceTask()).toEqual(before)
  })

  it.each(['done', 'delay', 'keep'] as const)(
    'lets an Inbox-scoped %s, which writes only Ada rows, through',
    async (decision) => {
      const { graceTask, decide } = await setUpLateSharedTask()
      const before = await graceTask()

      expect(await refusal(decide(decision))).toBeUndefined()
      expect(await graceTask()).toEqual(before)
    },
  )
})

/** Ada's Inbox Task with a subtask moved to Work, and an accepted contact for Grace to share it with. */
const setUpSubtaskOnAnotherList = async () => {
  const base = await setUp()
  const { t, userId, workId, tasks } = base
  const { childId, contactId } = await t.run(async (ctx) => {
    const parent = (await ctx.db.get(tasks.work as Id<'tasks'>))!
    await ctx.db.patch(parent._id, {
      parentId: tasks.inbox as Id<'tasks'>,
      teamId: workId,
    })
    const graceId = (await ctx.db.query('users').collect()).find((row) => row.clerkId === 'grace')!._id
    const contactId = await ctx.db.insert('contacts', {
      inviterUserId: userId,
      inviteeUserId: graceId,
      inviteeEmail: 'grace@example.com',
      inviteeEmailNormalized: 'grace@example.com',
      status: 'accepted',
      inviteTokenHash: 'hash',
      createdAt: 0,
    })
    return { childId: parent._id as string, contactId }
  })
  const memberships = () => t.run(async (ctx) => await ctx.db.query('taskMemberships').collect())
  const share = (kind: 'share' | 'unshare', scope: ToolScope) =>
    t.mutation(
      kind === 'share' ? internal.taskSharing.shareToContactForUser : internal.taskSharing.unshareFromContactForUser,
      { userId, taskId: tasks.inbox, contactId, scope },
    )
  return { ...base, childId, contactId, memberships, share }
}

describe('tool scope on a share whose subtask sits on another List', () => {
  it('refuses an Inbox-scoped share and unshare of the Inbox parent, and writes no membership', async () => {
    const { inboxId, workId, memberships, share } = await setUpSubtaskOnAnotherList()

    expect(await refusal(share('share', { teamIds: [inboxId, workId], scopedTeamId: inboxId }))).toBe(
      'Access denied for this team',
    )
    expect(await memberships()).toEqual([])

    expect(await refusal(share('share', { teamIds: [inboxId, workId] }))).toBeUndefined()
    const shared = await memberships()
    expect(shared).toHaveLength(2)

    expect(await refusal(share('unshare', { teamIds: [inboxId, workId], scopedTeamId: inboxId }))).toBe(
      'Access denied for this team',
    )
    expect(await memberships()).toEqual(shared)
  })

  it('lets an org-wide share and unshare of the parent through, subtask included', async () => {
    const { inboxId, workId, childId, memberships, share } = await setUpSubtaskOnAnotherList()

    expect(await refusal(share('share', { teamIds: [inboxId, workId] }))).toBeUndefined()
    expect((await memberships()).map((row) => row.taskId as string)).toContain(childId)
    expect(await refusal(share('unshare', { teamIds: [inboxId, workId] }))).toBeUndefined()
    expect(await memberships()).toEqual([])
  })
})
