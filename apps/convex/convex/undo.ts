import { ConvexError, v } from 'convex/values'
import { includes, map } from 'lodash'
import {
  planReceiptUndo,
  receiptHasUndo,
  receiptSummary,
  receiptTaskRows,
  receiptUndoneLine,
  type ReceiptEffect,
  type ReceiptTagFields,
  type ReceiptTaskFields,
  type ReceiptUndoStep,
} from '@karine/task-logic/receipt'
import { occurrenceWriteArgs } from '@karine/types/series'

import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { internalMutation, type MutationCtx, type QueryCtx } from './_generated/server'
import { receiptNow, taskReader } from './lib/receiptWrites'
import { pauseForUserInner, reenableForUserInner } from './lib/series'
import { deleteTagForUser, updateTagForUser } from './lib/tagWrite'
import { toggleMyDoneHandler } from './lib/taskShare'
import { unarchiveForUserInner } from './lib/taskUnarchive'
import {
  archiveForUserInner,
  deleteForUserInner,
  markAsCompletedForUserInner,
  uncompleteForUserInner,
  updateForUserInner,
} from './lib/taskWrite'
import { archiveTeamForUser, deleteTeamForUser, renameTeamForUser, unarchiveTeamForUser } from './lib/teamWrite'

/**
 * Undo of an Activity row (Convex GLOSSARY § Activity): puts back each thing its writes touched, from their net change,
 * and deletes what they created.
 */

/**
 * Writes as an Activity row shows them: the summary, the Task rows with live titles, and whether Undo would put
 * anything back now.
 */
export const effectsView = async (
  ctx: QueryCtx,
  writes: { userId: Id<'users'>; effects: readonly ReceiptEffect[]; undoneAt?: number; undoKept?: string[] },
) => {
  const { effects } = writes
  const { rows, moreCount } = receiptTaskRows(effects)
  const undone = writes.undoneAt !== undefined
  const readTask = await taskReader(ctx, writes.userId)
  const now = undone ? null : await receiptNow(ctx, effects, readTask)
  const liveRows = await Promise.all(
    map(rows, async (row) => {
      const task = await readTask(row.taskId)
      return task && task.status !== 'deleted'
        ? { taskId: row.taskId, title: task.title, gone: false }
        : { taskId: row.taskId, title: row.title, gone: true }
    }),
  )
  return {
    summary: receiptSummary(effects),
    rows: liveRows,
    moreCount,
    hasUndo: now !== null && receiptHasUndo(effects) && planReceiptUndo(effects, now).steps.length > 0,
    undone,
    undoneLine: undone ? receiptUndoneLine(writes.undoKept ?? []) : null,
  }
}

const restoredUpdate = (fields: ReceiptTaskFields) => ({
  ...(fields.title != null ? { title: String(fields.title) } : {}),
  ...(fields.description !== undefined
    ? { description: fields.description == null ? '' : String(fields.description) }
    : {}),
  ...(fields.priority != null ? { priority: String(fields.priority) } : {}),
  ...(fields.status != null ? { status: String(fields.status) } : {}),
  ...(fields.tagIds !== undefined ? { tagIds: Array.isArray(fields.tagIds) ? fields.tagIds : [] } : {}),
  ...(fields.dueTime !== undefined ? { dueTime: typeof fields.dueTime === 'number' ? fields.dueTime : null } : {}),
  ...(fields.endTime !== undefined ? { endTime: typeof fields.endTime === 'number' ? fields.endTime : null } : {}),
  ...(fields.teamId != null ? { teamId: String(fields.teamId) } : {}),
})

const restoredTag = (fields: ReceiptTagFields) => ({
  ...(fields.title != null ? { title: fields.title } : {}),
  ...(fields.color != null ? { color: fields.color } : {}),
  ...(fields.status != null ? { status: fields.status } : {}),
})

/** One write of an Undo, as its own transaction: one that's refused is named on the row and the rest run. */
export const runUndoStep = internalMutation({
  args: { userId: v.id('users'), step: v.any() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    const userId = user._id as string
    const step = args.step as ReceiptUndoStep
    switch (step.action) {
      case 'delete':
        await deleteForUserInner(ctx, user, { taskId: step.taskId })
        break
      case 'update':
        await updateForUserInner(ctx, user, {
          taskId: step.taskId,
          ...restoredUpdate(step.fields),
        })
        break
      case 'uncomplete':
        await uncompleteForUserInner(ctx, user, { taskId: step.taskId })
        break
      case 'complete':
        await markAsCompletedForUserInner(ctx, user, { taskId: step.taskId })
        break
      case 'unarchive':
        await unarchiveForUserInner(ctx, user, { taskId: occurrenceWriteArgs(step.taskId).baseTaskId })
        break
      case 'archive':
        await archiveForUserInner(ctx, user, { taskId: step.taskId })
        break
      case 'pauseSeries':
        await pauseForUserInner(ctx, user, step.taskId)
        break
      case 'resumeSeries':
        await reenableForUserInner(ctx, user, step.taskId)
        break
      case 'setMyDone':
        await toggleMyDoneHandler(ctx, { taskId: occurrenceWriteArgs(step.taskId).baseTaskId, myDone: step.done }, user)
        break
      case 'deleteTag':
        await deleteTagForUser(ctx, { userId, tagId: step.tagId })
        break
      case 'updateTag':
        await updateTagForUser(ctx, { userId, tagId: step.tagId, ...restoredTag(step.fields) })
        break
      case 'deleteList':
        await deleteTeamForUser(ctx, { userId, teamId: step.teamId })
        break
      case 'archiveList':
        await archiveTeamForUser(ctx, { userId, teamId: step.teamId })
        break
      case 'unarchiveList':
        await unarchiveTeamForUser(ctx, { userId, teamId: step.teamId })
        break
      case 'renameList':
        await renameTeamForUser(ctx, { userId, teamId: step.teamId, name: step.title })
        break
    }
    return null
  },
})

/**
 * Runs an Undo plan for an Activity row's effects, each step as its own transaction. Returns the names of what it
 * couldn't put back: planned as kept, or refused.
 */
export const runUndo = async (ctx: MutationCtx, userId: Id<'users'>, effects: readonly ReceiptEffect[]) => {
  const { steps, kept } = planReceiptUndo(effects, await receiptNow(ctx, effects, await taskReader(ctx, userId)))
  for (const step of steps) {
    try {
      await ctx.runMutation(internal.undo.runUndoStep, { userId, step })
    } catch (error) {
      console.error('Undo step refused:', error)
      if (!includes(kept, step.name)) kept.push(step.name)
    }
  }
  return kept
}
