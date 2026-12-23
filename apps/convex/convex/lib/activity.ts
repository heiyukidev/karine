import { compact, every, groupBy, isEmpty, isEqual, map, toPairs, trim, uniq } from 'lodash'
import type { ReceiptEffect } from '@karine/task-logic/receipt'
import { occurrenceWriteArgs } from '@karine/types/series'

import type { Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { ActivityActor } from './activityValidators'
import { getUserTeamIds } from './auth'
import { formatInviterDisplayName } from './contactTokens'
import { getDocById } from './getDocById'
import { effectOfWrite, findTask, snapshotBeforeWrite } from './receiptWrites'

/** Writes by the same actor on the same one thing this close together share an Activity row. */
export const ACTIVITY_MERGE_MS = 2 * 60 * 1000

/** The one thing an effect touched, keyed by kind, or null for a line with nothing behind it. */
const subjectOf = (effect: ReceiptEffect): string | null => {
  if ('taskId' in effect) return `task:${effect.taskId}`
  if ('tagId' in effect) return `tag:${effect.tagId}`
  if ('teamId' in effect) return `list:${effect.teamId}`
  return null
}

const orgOfEffect = async (ctx: QueryCtx, effect: ReceiptEffect): Promise<Id<'orgs'> | null> => {
  let teamId: string | undefined
  if ('taskId' in effect) teamId = (await findTask(ctx, effect.taskId))?.teamId
  else if ('tagId' in effect) teamId = (await getDocById(ctx, 'tags', effect.tagId))?.teamId
  else if ('teamId' in effect) teamId = effect.teamId
  const team = teamId ? await getDocById(ctx, 'teams', teamId) : null
  return team ? ctx.db.normalizeId('orgs', team.orgId) : null
}

/** Whose thing an effect touched: a Task's owner, else the writer's own List or tag. */
const ownerOfEffect = async (ctx: QueryCtx, effect: ReceiptEffect, writerId: Id<'users'>): Promise<Id<'users'>> => {
  if (!('taskId' in effect)) return writerId
  const task = await findTask(ctx, effect.taskId)
  return (task && ctx.db.normalizeId('users', task.ownerId)) || writerId
}

const contactActor = async (ctx: QueryCtx, userId: Id<'users'>): Promise<ActivityActor> => {
  const user = await ctx.db.get(userId)
  return { kind: 'contact', userId, name: user ? formatInviterDisplayName(user) : 'A Contact' }
}

/**
 * Adds a write's row, or merges it into the latest one; answers the row that holds it. A `separate` write keeps a row
 * of its own, so its Undo puts back only that write.
 */
const addRow = async (
  ctx: MutationCtx,
  row: { userId: Id<'users'>; orgId: Id<'orgs'>; actor: ActivityActor; effects: ReceiptEffect[] },
  separate = false,
): Promise<Id<'activity'>> => {
  const at = Date.now()
  const latest = await ctx.db
    .query('activity')
    .withIndex('by_userId_and_orgId_and_at', (q) => q.eq('userId', row.userId).eq('orgId', row.orgId))
    .order('desc')
    .first()
  const subjects = uniq(map(row.effects, subjectOf))
  const subject = subjects.length === 1 ? subjects[0] : null
  const merges =
    !separate &&
    latest !== null &&
    subject !== null &&
    latest.undoneAt === undefined &&
    // From the row's first write, not its last: a run of edits stops merging two minutes after it began.
    at - latest._creationTime < ACTIVITY_MERGE_MS &&
    isEqual(latest.actor, row.actor) &&
    every(latest.effects, (effect) => subjectOf(effect) === subject)
  if (merges) {
    await ctx.db.patch(latest._id, { effects: [...latest.effects, ...row.effects], at })
    return latest._id
  }
  return await ctx.db.insert('activity', { ...row, at })
}

/**
 * The one call that puts a write in Activity, with the effects its Undo puts back. Each row goes to whoever owns
 * what was touched: a Contact's edit on a shared Task reads on the owner's Activity by the Contact's name. `orgId`
 * is for a write whose thing is gone (a Task deleted for good); otherwise it is found from what was touched. Answers
 * the writer's own row, or null when the write landed only on other owners' Activity.
 */
export const recordActivity = async (
  ctx: MutationCtx,
  write: {
    userId: Id<'users'>
    actor: ActivityActor
    effects: ReceiptEffect[]
    orgId?: Id<'orgs'>
    /** Keep the writer's own row apart from the one before it, as `addRow` says. */
    separate?: boolean
  },
): Promise<Id<'activity'> | null> => {
  let ownRow: Id<'activity'> | null = null
  const byOwner: { ownerId: Id<'users'>; effect: ReceiptEffect }[] = []
  for (const effect of write.effects) {
    byOwner.push({ ownerId: await ownerOfEffect(ctx, effect, write.userId), effect })
  }
  for (const [ownerId, rows] of toPairs(groupBy(byOwner, 'ownerId'))) {
    const effects = map(rows, 'effect')
    const own = ownerId === write.userId
    const orgId = (own ? write.orgId : undefined) ?? (await orgOfEffect(ctx, effects[0]))
    if (!orgId) continue
    const rowId = await addRow(
      ctx,
      {
        userId: ownerId as Id<'users'>,
        orgId,
        actor: own ? write.actor : await contactActor(ctx, write.userId),
        effects,
      },
      own && write.separate,
    )
    if (own) ownRow = rowId
  }
  return ownRow
}

type ToolWrite = { userId: Id<'users'>; actor: ActivityActor; toolName: string; toolArgs: Record<string, unknown> }

/**
 * Runs a write named by its task tool (`taskToolCatalog`) and records what it changed in Activity: the before and
 * after its Undo puts back.
 */
export const recordWrite = async <T>(ctx: MutationCtx, write: ToolWrite, run: () => Promise<T>): Promise<T> => {
  // Only a new List's write needs the Lists there before it, to tell a new one from one a `createId` returned.
  const teamIds = write.toolName === 'create_team' ? await getUserTeamIds(ctx, write.userId) : []
  const before = await snapshotBeforeWrite(ctx, { ...write, teamIds })
  const result = await run()
  const effect = await effectOfWrite(ctx, { ...write, before, result })
  if (effect) await recordActivity(ctx, { userId: write.userId, actor: write.actor, effects: [effect] })
  return result
}

/**
 * A write on several Tasks at once (MCP `move_tasks`, `update_tasks`): each Task's change is recorded as `update_task`
 * records one, on one row of its own, so its Undo puts every Task back.
 */
export const recordTaskWrites = async <T>(
  ctx: MutationCtx,
  write: { userId: Id<'users'>; actor: ActivityActor; taskIds: string[] },
  run: () => Promise<T>,
): Promise<T> => {
  const taskIds = uniq(compact(map(write.taskIds, (taskId) => occurrenceWriteArgs(trim(taskId)).baseTaskId)))
  const writes = map(taskIds, (taskId) => ({
    userId: write.userId,
    toolName: 'update_task',
    toolArgs: { taskId },
  }))
  const befores = []
  for (const each of writes) befores.push(await snapshotBeforeWrite(ctx, { ...each, teamIds: [] }))
  const result = await run()
  const effects = []
  for (const [index, each] of writes.entries()) {
    effects.push(await effectOfWrite(ctx, { ...each, before: befores[index]!, result: null }))
  }
  const written = compact(effects)
  if (!isEmpty(written)) {
    await recordActivity(ctx, { userId: write.userId, actor: write.actor, effects: written, separate: true })
  }
  return result
}

/**
 * A Task write with nothing Undo can put back, such as a delete for good or a skipped occurrence: its row names the
 * Task by `summary`.
 */
export const recordTaskWriteWithoutUndo = async (
  ctx: MutationCtx,
  write: { userId: Id<'users'>; actor: ActivityActor; taskId: string; summary: (title: string) => string },
  run: () => Promise<unknown>,
) => {
  const task = await findTask(ctx, write.taskId)
  const team = task ? await getDocById(ctx, 'teams', task.teamId) : null
  const orgId = team ? ctx.db.normalizeId('orgs', team.orgId) : null
  const result = await run()
  if (task && orgId) {
    await recordActivity(ctx, {
      userId: write.userId,
      actor: write.actor,
      orgId,
      effects: [{ kind: 'other', summary: write.summary(trim(task.title)) }],
    })
  }
  return result
}

/** A tag deleted for good: its row names it, with nothing Undo can put back. */
export const recordTagDeleted = async (
  ctx: MutationCtx,
  write: { userId: Id<'users'>; actor: ActivityActor; tagId: string },
  run: () => Promise<unknown>,
) => {
  const tag = await getDocById(ctx, 'tags', write.tagId)
  const team = tag ? await getDocById(ctx, 'teams', tag.teamId) : null
  const orgId = team ? ctx.db.normalizeId('orgs', team.orgId) : null
  const result = await run()
  if (tag && orgId) {
    await recordActivity(ctx, {
      userId: write.userId,
      actor: write.actor,
      orgId,
      effects: [{ kind: 'other', summary: `Deleted the tag '${trim(tag.title)}'` }],
    })
  }
  return result
}
