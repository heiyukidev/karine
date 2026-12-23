// @vitest-environment edge-runtime
import { convexTest } from 'convex-test'
import { describe, expect, it, vi } from 'vitest'
import schema from './schema'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { ACTIVITY_MERGE_MS } from './lib/activity'

const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts'])

const CLERK_ID = 'clerk_activity_owner'
const CONTACT_CLERK_ID = 'clerk_activity_contact'

const userRow = (clerkId: string, firstName: string) => ({
  clerkId,
  firstName,
  lastName: 'Lovelace',
  email: `${clerkId}@example.com`,
  isActive: true,
  isBlocked: false,
  isEmailValid: true,
  isAgreeingToTermsOfService: true,
})

const setUp = async () => {
  const t = convexTest(schema, modules)
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert('users', userRow(CLERK_ID, 'Ada'))
    const contactId = await ctx.db.insert('users', userRow(CONTACT_CLERK_ID, 'Grace'))
    const orgId = await ctx.db.insert('orgs', { name: 'Home', ownerIds: [userId], isActive: true })
    const inboxId = await ctx.db.insert('teams', {
      name: 'Inbox',
      orgId,
      ownerIds: [userId],
      memberIds: [userId],
      isActive: true,
      isDeletable: false,
    })
    return { userId, contactId, orgId, inboxId }
  })
  const asUser = t.withIdentity({ subject: CLERK_ID })
  const createTask = async (title: string) =>
    (await asUser.mutation(api.tasks.createForCurrentUser, { title, teamId: ids.inboxId }))!._id as string
  const activity = async () => await asUser.query(api.activity.listForCurrentUser, { orgId: ids.orgId })
  const task = async (taskId: string) => await t.run(async (ctx) => await ctx.db.get(taskId as Id<'tasks'>))
  return { t, asUser, ...ids, createTask, activity, task }
}

describe('Activity', () => {
  it('keeps one row for a run of click edits on one Task, undone to where it began', async () => {
    const { asUser, createTask, activity, task } = await setUp()
    const id = await createTask('Gym')
    await asUser.mutation(api.tasks.updateForCurrentUser, { taskId: id, title: 'Gym class' })
    await asUser.mutation(api.tasks.updateForCurrentUser, { taskId: id, title: 'Yoga', priority: 'High' })

    const rows = await activity()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ actor: { kind: 'you' }, summary: "Created 'Gym' · Changed 'Yoga'" })

    // Undo of a row that made the Task deletes it.
    await asUser.mutation(api.activity.undoForCurrentUser, { activityId: rows[0]._id })
    expect(await task(id)).toBeNull()
  })

  it('stops merging a run of edits two minutes after it began, however close together they are', async () => {
    const { asUser, createTask, activity, task } = await setUp()
    const start = Date.now()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(start)
    let id = ''
    try {
      id = await createTask('Gym')
      vi.setSystemTime(start + ACTIVITY_MERGE_MS - 1000)
      await asUser.mutation(api.tasks.updateForCurrentUser, { taskId: id, title: 'Gym class' })
      vi.setSystemTime(start + ACTIVITY_MERGE_MS + 1000)
      await asUser.mutation(api.tasks.updateForCurrentUser, { taskId: id, title: 'Yoga' })
    } finally {
      vi.useRealTimers()
    }

    const rows = await activity()
    expect(rows.map((row) => row.summary)).toEqual([
      "Renamed 'Gym class' to 'Yoga'",
      "Created 'Gym' · Renamed 'Gym' to 'Gym class'",
    ])
    // Undo of the later row leaves the Task the first row made.
    await asUser.mutation(api.activity.undoForCurrentUser, { activityId: rows[0]._id })
    expect((await task(id))?.title).toBe('Gym class')
  })

  it('lists a skipped occurrence and a tag deleted for good, with no Undo', async () => {
    const { asUser, inboxId, activity } = await setUp()
    const due = Date.UTC(2026, 0, 5, 9)
    const habitId = (await asUser.mutation(api.tasks.createForCurrentUser, {
      title: 'Stretch',
      teamId: inboxId,
      dueTime: due,
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
    }))!._id as string
    await asUser.mutation(api.tasks.skipNextOccurrence, { taskId: habitId, occurrenceDueTime: due })
    const tagId = (await asUser.mutation(api.tags.createForCurrentUser, { teamId: inboxId, title: 'Home' })) as
      | string
      | { _id: string }
    await asUser.mutation(api.tags.deleteForCurrentUser, { tagId: typeof tagId === 'string' ? tagId : tagId._id })

    const summaries = (await activity()).map((row) => ({ summary: row.summary, hasUndo: row.hasUndo }))
    expect(summaries).toEqual(
      expect.arrayContaining([
        { summary: "Deleted the tag 'Home'", hasUndo: false },
        { summary: "Skipped an occurrence of 'Stretch'", hasUndo: false },
      ]),
    )
  })

  it("names an MCP agent's write by the name its client gave", async () => {
    const { t, userId, inboxId, createTask, activity, task } = await setUp()
    const id = await createTask('Taxes')
    await t.mutation(internal.activity.rememberMcpAgent, { userId, clientId: 'client-1', name: 'Claude' })

    const out = await t.mutation(internal.activity.runMcpWrite, {
      userId,
      teamIds: [inboxId],
      clientId: 'client-1',
      toolName: 'update_task',
      toolArgs: { taskId: id, title: 'Pay taxes' },
    })
    expect(out).toMatchObject({ ok: true })

    const [row] = await activity()
    expect(row).toMatchObject({
      actor: { kind: 'mcp', name: 'Claude' },
      summary: "Renamed 'Taxes' to 'Pay taxes'",
      hasUndo: true,
    })
    await t.withIdentity({ subject: CLERK_ID }).mutation(api.activity.undoForCurrentUser, { activityId: row._id })
    expect((await task(id))?.title).toBe('Taxes')

    // A refused write is the tool's error, with no row.
    const refused = await t.mutation(internal.activity.runMcpWrite, {
      userId,
      teamIds: [inboxId],
      clientId: 'client-unknown',
      toolName: 'update_task',
      toolArgs: { taskId: 'not-a-task', title: 'X' },
    })
    expect(refused).toMatchObject({ ok: false })
    expect(await activity()).toHaveLength(2)
  })

  it('lets an MCP agent make a List, then move and tag several Tasks onto it in one write, all or nothing', async () => {
    const { t, userId, orgId, inboxId, createTask, activity, task } = await setUp()
    const mcpWrite = async (teamIds: string[], toolName: string, toolArgs: Record<string, unknown>) =>
      await t.mutation(internal.activity.runMcpWrite, { userId, teamIds, clientId: 'client-1', toolName, toolArgs })
    const taxes = await createTask('Taxes')
    const rent = await createTask('Rent')

    const made = await mcpWrite([inboxId], 'create_team', { name: 'Paperwork', orgId })
    expect(made).toMatchObject({ ok: true, data: { name: 'Paperwork', orgId } })
    const listId = (made as { data: { _id: string } }).data._id
    const lists = [inboxId, listId]
    const tagged = await mcpWrite(lists, 'create_tag', { title: 'admin', teamId: listId })
    const tagId = (tagged as { data: { _id: string } }).data._id
    await t.run(async (ctx) => await ctx.db.patch(rent as Id<'tasks'>, { tagIds: ['tag-kept'] }))

    expect(await mcpWrite(lists, 'move_tasks', { taskIds: [taxes, rent], teamId: listId })).toMatchObject({
      ok: true,
      data: { updated: 2 },
    })
    expect(await mcpWrite(lists, 'update_tasks', { taskIds: [taxes, rent], addTagIds: [tagId] })).toMatchObject({
      ok: true,
    })

    expect(await task(taxes)).toMatchObject({ teamId: listId, tagIds: [tagId] })
    expect(await task(rent)).toMatchObject({ teamId: listId, tagIds: ['tag-kept', tagId] })
    const [tagRow, moveRow] = await activity()
    expect(moveRow).toMatchObject({ actor: { kind: 'mcp' }, summary: 'Moved 2 Tasks to Paperwork', hasUndo: true })
    expect(tagRow).toMatchObject({ hasUndo: true })

    // Undo puts back every Task the one write moved.
    await t.withIdentity({ subject: CLERK_ID }).mutation(api.activity.undoForCurrentUser, { activityId: tagRow!._id })
    expect(await task(rent)).toMatchObject({ teamId: listId, tagIds: ['tag-kept'] })
    await t.withIdentity({ subject: CLERK_ID }).mutation(api.activity.undoForCurrentUser, { activityId: moveRow!._id })
    expect(await task(taxes)).toMatchObject({ teamId: inboxId })
    expect(await task(rent)).toMatchObject({ teamId: inboxId })
    await mcpWrite(lists, 'update_tasks', { taskIds: [taxes], addTagIds: [tagId] })

    // A refusal on the second Task refuses the whole write: the first one, written before it, is put back.
    const refused = await mcpWrite(lists, 'update_tasks', {
      taskIds: [taxes, 'not-a-task'],
      removeTagIds: [tagId],
      teamId: listId,
    })
    expect(refused).toEqual({ ok: false, message: 'Task not found (task not-a-task); no Task was changed' })
    expect(await task(taxes)).toMatchObject({ teamId: inboxId, tagIds: [tagId] })
  })

  it("shows a Contact's edit on a shared Task in its owner's Activity, by the Contact's name", async () => {
    const { t, userId, contactId, createTask, activity } = await setUp()
    const id = await createTask('Groceries')
    await t.run(async (ctx) => {
      await ctx.db.insert('taskMemberships', {
        taskId: id as Id<'tasks'>,
        userId: contactId,
        teamId: null,
        grantedByUserId: userId,
        grantedAt: Date.now(),
      })
    })

    await t
      .withIdentity({ subject: CONTACT_CLERK_ID })
      .mutation(api.tasks.updateForCurrentUser, { taskId: id, title: 'Groceries and bread' })

    expect((await activity())[0]).toMatchObject({
      actor: { kind: 'contact', name: 'Grace Lovelace' },
      summary: "Renamed 'Groceries' to 'Groceries and bread'",
    })
  })
})
