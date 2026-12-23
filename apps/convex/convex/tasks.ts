import { ConvexError, v } from 'convex/values'
import { IANAZone } from 'luxon'
import { compact, every, filter, includes, intersection, map, trim, uniq } from 'lodash'
import { TagStatus } from '@karine/types'
import { mutation, query, internalQuery, internalMutation, type MutationCtx, type QueryCtx } from './_generated/server'
import type { Doc, Id } from './_generated/dataModel'
import { canonicalTaskSort } from './lib/taskDoc'
import {
  archiveByGoogleSeriesInner,
  createAdminInner,
  findByGoogleEventInner,
  reassignCalendarTasksHandler,
  updateAdminInner,
  upsertInner,
} from './lib/googleTaskSync'

export { reassignCalendarTasksHandler }
import { recordTaskWriteWithoutUndo, recordWrite } from './lib/activity'
import { resolveUser, getUserTeamIds } from './lib/auth'
import { getTaskMembershipForUser, taskForReader, userCanReadTask } from './lib/taskShareAuthz'
import {
  assertUserCanRegisterTaskImageUpload,
  assertTaskImageExportAllowed,
  getTaskImageUrlIfAllowed,
} from './lib/taskImageAccess'
import { listAttachmentsForTask } from './lib/taskAttachments'
import { pauseForUserInner, reenableForUserInner } from './lib/series'
import {
  addAttachmentsForUser as addAttachmentsForUserInner,
  registerUploadForUser,
  removeAttachmentForUser as removeAttachmentForUserInner,
} from './lib/taskAttachmentWrite'
import { scheduleDomainEvent, scheduleTaskDomainEvent } from './lib/productAnalytics'
import { buildPlanningList, loadPlanningTasksForOwners, loadPlanningTasksForUser } from './lib/planningList'
import {
  archiveForUserInner,
  createForUserInner,
  createWebSubtaskForOwner,
  deleteForUserInner,
  getUnarchiveScopeForTask,
  markAsCompletedForUserInner,
  skipOccurrenceForUserInner,
  unarchiveForUserInner,
  uncompleteForUserInner,
  updateForUserInner,
  type ArchiveForCurrentUserHandlerArgs,
  type CreateForCurrentUserHandlerArgs,
  type DeleteForCurrentUserHandlerArgs,
  type MarkAsCompletedHandlerArgs,
  type MarkAsUncompletedHandlerArgs,
  type SkipNextOccurrenceHandlerArgs,
  type UnarchiveForUserArgs,
  type UpdateForCurrentUserHandlerArgs,
} from './lib/taskWrite'
import { getDocById } from './lib/getDocById'
import { queryAsOfMs } from './lib/asOf'
import { virtualWindowStartForDueFilter } from './lib/taskToolExecutor'
import {
  assertTaskInScope,
  assertTeamInScope,
  toolScopeRefusal,
  toolScopeRefusalMessage,
  toolScopeValidator,
} from './lib/toolScope'
import { assertUploadRateLimit } from './lib/uploadRateLimit'
import { createForUserArgs, taskWriteOriginValidator, updateForUserArgs } from './lib/taskWriteValidators'

export type { MarkAsUncompletedHandlerArgs, SkipNextOccurrenceHandlerArgs } from './lib/taskWrite'

const findById = async (ctx: any, taskId: string) => {
  try {
    return await getDocById(ctx, 'tasks', taskId)
  } catch {
    return null
  }
}

export const listForCurrentUser = query({
  args: {
    orgId: v.optional(v.string()),
    teamIds: v.optional(v.array(v.string())),
    status: v.optional(v.string()),
    priorities: v.optional(v.array(v.string())),
    tagIds: v.optional(v.array(v.string())),
    noTags: v.optional(v.boolean()),
    afterDueDate: v.optional(v.number()),
    beforeDueDate: v.optional(v.number()),
    /** The User's IANA time zone, so a Today list expands repeats from their local midnight. */
    timeZone: v.optional(v.string()),
    /**
     * Every Tag in `tagIds` must be on the Task, as MCP `list_tasks` reads Tags (without it, any one
     * Tag matches). A Tag that is deleted or not the User's to see then matches nothing.
     */
    allTags: v.optional(v.boolean()),
    title: v.optional(v.string()),
    skipDueDateFilter: v.optional(v.boolean()),
    /** The time the list answers as of (see `queryAsOfMs`); the server clock when missing. */
    asOfMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return []

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) return []

    const allowedTeamIds = await getUserTeamIds(ctx, user._id, args.orgId)

    let targetTeamIds: string[]
    if (args.teamIds && args.teamIds.length > 0) {
      targetTeamIds = intersection(args.teamIds, allowedTeamIds)
    } else {
      targetTeamIds = allowedTeamIds
    }

    if (targetTeamIds.length === 0) return []
    if (args.allTags && !(await allTagsVisible(ctx, user._id as string, args.tagIds ?? []))) return []

    const nowMs = queryAsOfMs(args.asOfMs)
    const timeZone = args.timeZone && IANAZone.isValidZone(args.timeZone) ? args.timeZone : 'UTC'
    const { orgId: _orgId, teamIds: _teamIds, timeZone: _timeZone, asOfMs: _asOfMs, ...filters } = args
    // With a time zone, a Today list expands repeats from the User's local midnight, not UTC midnight.
    const virtualWindowStart = args.timeZone
      ? virtualWindowStartForDueFilter({
          orgWideReads: true,
          afterDueDate: filters.afterDueDate,
          beforeDueDate: filters.beforeDueDate,
          timeZone,
          nowMs,
        })
      : undefined
    const allTasks = await loadPlanningTasksForUser(ctx, {
      userId: user._id as string,
      teamIds: targetTeamIds,
      filters,
    })
    const list = buildPlanningList({ allTasks, filters, nowMs, virtualWindowStart })
    return await withMyDoneOnPlacedTasks(ctx, user._id as string, list, allowedTeamIds)
  },
})

/** Whether every Tag is one the User can see: not deleted, and on one of their Lists. */
const allTagsVisible = async (ctx: QueryCtx, userId: string, tagIds: string[]): Promise<boolean> => {
  const teamIds = await getUserTeamIds(ctx, userId)
  const tags = await Promise.all(map(tagIds, (tagId) => findTagById(ctx, tagId)))
  return every(tags, (tag) => !!tag && tag.status !== TagStatus.deleted && includes(teamIds, tag.teamId))
}

const findTagById = async (ctx: QueryCtx, tagId: string) => {
  const id = ctx.db.normalizeId('tags', tagId)
  return id ? await ctx.db.get(id) : null
}

/**
 * A Task the User reaches only through a placement (shared from a List they aren't on) carries `myDone`, the
 * User's own My Done, so its Done control toggles that instead of completing the Task for everyone. A shared
 * repeat carries `doneLocked` instead: completing one of its occurrences needs the Task's List, and My Done is
 * kept once for the whole Series, so a per-occurrence Done there would mark every occurrence.
 */
const withMyDoneOnPlacedTasks = async <T extends { _id: string; teamId: string; recurrence?: unknown }>(
  ctx: QueryCtx,
  userId: string,
  tasks: T[],
  ownTeamIds: string[],
): Promise<(T & { myDone?: boolean; doneLocked?: true })[]> =>
  await Promise.all(
    map(tasks, async (task) => {
      if (includes(ownTeamIds, task.teamId)) return task
      if (task.recurrence) return { ...task, doneLocked: true as const }
      const taskId = ctx.db.normalizeId('tasks', task._id)
      const membership = taskId ? await getTaskMembershipForUser(ctx, taskId, userId) : null
      return membership
        ? { ...task, myDone: membership.myDoneAt !== undefined }
        : { ...task, doneLocked: true as const }
    }),
  )

export const getForCurrentUser = query({
  args: { taskId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return null

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) return null

    const task = await findById(ctx, args.taskId)
    if (!task) return null

    const teamIds = await getUserTeamIds(ctx, user._id)
    if (!(await userCanReadTask(ctx, user._id as string, task, teamIds))) return null

    return taskForReader(user._id as string, task)
  },
})

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await resolveUser(ctx)
    await assertUploadRateLimit(ctx, user._id as string)
    await scheduleDomainEvent(ctx, {
      distinctId: user._id as string,
      event: 'task_attachment_upload_url_requested',
      properties: {},
    })
    return await ctx.storage.generateUploadUrl()
  },
})

export const registerTaskImageUpload = mutation({
  args: { storageId: v.id('_storage') },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    const existing = await ctx.db
      .query('taskImageUploads')
      .withIndex('by_storageId', (q) => q.eq('storageId', args.storageId))
      .first()
    await assertUserCanRegisterTaskImageUpload(ctx, user._id, args.storageId)
    if (existing) {
      return existing._id
    }
    return await ctx.db.insert('taskImageUploads', {
      userId: user._id,
      storageId: args.storageId,
      createdAt: Date.now(),
    })
  },
})

export const registerTaskAttachmentUploadHandler = async (
  ctx: MutationCtx,
  args: {
    storageId: Id<'_storage'>
    contentType: string
    fileName?: string
    sizeBytes?: number
  },
) => {
  const user = await resolveUser(ctx)
  const registered = await registerUploadForUser(ctx, user, args)
  return registered.uploadId
}

export const registerTaskAttachmentUpload = mutation({
  args: {
    storageId: v.id('_storage'),
    contentType: v.string(),
    fileName: v.optional(v.string()),
    sizeBytes: v.optional(v.number()),
  },
  handler: registerTaskAttachmentUploadHandler,
})

export const getImageUrl = query({
  args: {
    storageId: v.id('_storage'),
    taskId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return null
    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) return null
    const teamIds = await getUserTeamIds(ctx, user._id)
    return getTaskImageUrlIfAllowed(ctx, user._id, args.storageId, teamIds, args.taskId)
  },
})

type RecordTaskImageExportArgs = {
  storageId: Id<'_storage'>
  taskId: string
  surface: 'web' | 'mobile'
  action: 'save' | 'share'
}

export const recordTaskImageExportHandler = async (ctx: MutationCtx, args: RecordTaskImageExportArgs) => {
  const user = await resolveUser(ctx)
  const teamIds = await getUserTeamIds(ctx, user._id)
  await assertTaskImageExportAllowed(ctx, user._id, args.storageId, teamIds, args.taskId)

  await scheduleTaskDomainEvent(ctx, user._id, 'task_image_export_requested', args.taskId, {
    surface: args.surface,
    action: args.action,
  })

  return null
}

export const recordTaskImageExport = mutation({
  args: {
    storageId: v.id('_storage'),
    taskId: v.string(),
    surface: v.union(v.literal('web'), v.literal('mobile')),
    action: v.union(v.literal('save'), v.literal('share')),
  },
  handler: recordTaskImageExportHandler,
})

export const listTaskAttachments = query({
  args: { taskId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return []

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) return []

    const task = await findById(ctx, args.taskId)
    if (!task) return []

    const teamIds = await getUserTeamIds(ctx, user._id)
    if (!(await userCanReadTask(ctx, user._id as string, task, teamIds))) return []

    return listAttachmentsForTask(ctx, task._id)
  },
})

export const addTaskAttachmentsHandler = async (
  ctx: MutationCtx,
  args: { taskId: string; storageIds: Id<'_storage'>[] },
) => {
  const user = await resolveUser(ctx)
  return addAttachmentsForUserInner(ctx, user, args)
}

export const addTaskAttachments = mutation({
  args: {
    taskId: v.string(),
    storageIds: v.array(v.id('_storage')),
  },
  handler: addTaskAttachmentsHandler,
})

export const removeTaskAttachmentHandler = async (
  ctx: MutationCtx,
  args: { taskId: string; attachmentId: Id<'taskAttachments'> },
) => {
  const user = await resolveUser(ctx)
  return removeAttachmentForUserInner(ctx, user, args)
}

export const removeTaskAttachment = mutation({
  args: {
    taskId: v.string(),
    attachmentId: v.id('taskAttachments'),
  },
  handler: removeTaskAttachmentHandler,
})

export const addAttachmentsForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
    storageIds: v.array(v.id('_storage')),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return addAttachmentsForUserInner(ctx, user, { taskId: args.taskId, storageIds: args.storageIds })
  },
})

export const removeAttachmentForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
    attachmentId: v.id('taskAttachments'),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return removeAttachmentForUserInner(ctx, user, { taskId: args.taskId, attachmentId: args.attachmentId })
  },
})

/** A write the User clicked, recorded in Activity as the MCP tool that makes the same write. */
const clickWrite = <T>(ctx: MutationCtx, user: Doc<'users'>, toolName: string, args: object, run: () => Promise<T>) =>
  recordWrite(ctx, { userId: user._id, actor: { kind: 'you' }, toolName, toolArgs: { ...args } }, run)

export const createForCurrentUserHandler = async (ctx: MutationCtx, args: CreateForCurrentUserHandlerArgs) => {
  const user = await resolveUser(ctx)
  return clickWrite(ctx, user, 'create_task', args, () => createForUserInner(ctx, user, args))
}

export const createForUser = internalMutation({
  args: { ...createForUserArgs, scope: v.optional(toolScopeValidator) },
  handler: async (ctx, args) => {
    assertTeamInScope(args.scope, args.teamId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    const { userId: _userId, scope: _scope, ...innerArgs } = args
    return createForUserInner(ctx, user, innerArgs)
  },
})

export const createForCurrentUser = mutation({
  args: {
    title: v.string(),
    description: v.optional(v.string()),
    teamId: v.string(),
    /** Merged with tags derived from `#` tokens in `title`. */
    tagIds: v.optional(v.array(v.string())),
    priority: v.optional(v.string()),
    dueTime: v.optional(v.number()),
    timezone: v.optional(v.string()),
    recurrence: v.optional(
      v.object({
        rrule: v.string(),
        timezone: v.string(),
        isActive: v.boolean(),
      }),
    ),
    imageStorageId: v.optional(v.id('_storage')),
    attachmentStorageIds: v.optional(v.array(v.id('_storage'))),
    createId: v.optional(v.string()),
  },
  handler: createForCurrentUserHandler,
})

export const updateForCurrentUserHandler = async (ctx: MutationCtx, args: UpdateForCurrentUserHandlerArgs) => {
  const user = await resolveUser(ctx)
  const updated = await clickWrite(ctx, user, 'update_task', args, () => updateForUserInner(ctx, user, args))
  return updated && taskForReader(user._id as string, updated)
}

/**
 * One Task write per Task (MCP `move_tasks`, `update_tasks`), all in this one mutation: a refusal on any Task throws,
 * and the throw rolls back every Task written before it. The refusal names the Task it stopped on.
 */
export const bulkUpdateForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskIds: v.array(v.string()),
    teamId: v.optional(v.string()),
    addTagIds: v.optional(v.array(v.string())),
    removeTagIds: v.optional(v.array(v.string())),
    taskWriteOrigin: taskWriteOriginValidator,
    scope: v.optional(toolScopeValidator),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    const { userId: _userId, scope, taskIds, ...change } = args
    if (change.teamId !== undefined) assertTeamInScope(scope, change.teamId)
    for (const taskId of taskIds) {
      try {
        await assertTaskInScope(ctx, scope, taskId)
        await updateForUserInner(ctx, user, { taskId, ...change })
      } catch (error) {
        // A delegate's owner-only change throws a plain Error: answer it as a refusal too, naming the Task.
        const refusal = toolScopeRefusalMessage(error) ?? (error instanceof Error ? error.message : undefined)
        if (refusal !== undefined) throw toolScopeRefusal(`${refusal} (task ${taskId}); no Task was changed`)
        throw error
      }
    }
    return { updated: taskIds.length, taskIds }
  },
})

export const updateForUser = internalMutation({
  args: { ...updateForUserArgs, scope: v.optional(toolScopeValidator) },
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    if (args.teamId !== undefined) assertTeamInScope(args.scope, args.teamId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    const { userId: _userId, scope: _scope, ...innerArgs } = args
    return updateForUserInner(ctx, user, innerArgs)
  },
})

export const updateForCurrentUser = mutation({
  args: {
    taskId: v.string(),
    occurrenceDueTime: v.optional(v.number()),
    updateAllNext: v.optional(v.boolean()),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    status: v.optional(v.string()),
    priority: v.optional(v.string()),
    teamId: v.optional(v.string()),
    tagIds: v.optional(v.array(v.string())),
    dueTime: v.optional(v.union(v.number(), v.null())),
    endTime: v.optional(v.union(v.number(), v.null())),
    completedAt: v.optional(v.union(v.number(), v.null())),
    // Deprecated (ADR-0016): accepted from older clients but never persisted. Remove with the schema narrow.
    isTemplate: v.optional(v.boolean()),
    recurrence: v.optional(
      v.union(
        v.object({
          rrule: v.string(),
          exceptionOccurrences: v.optional(v.array(v.number())),
          // Deprecated (ADR-0016): promoted to exceptionOccurrences on write. Remove with the schema narrow.
          exceptionDates: v.optional(v.array(v.number())),
          timezone: v.string(),
          endAt: v.optional(v.number()),
          isActive: v.boolean(),
          previousTaskId: v.optional(v.string()),
          rootTaskId: v.optional(v.string()),
        }),
        v.null(),
      ),
    ),
    imageStorageId: v.optional(v.union(v.id('_storage'), v.null())),
  },
  handler: updateForCurrentUserHandler,
})

export const deleteForCurrentUserHandler = async (ctx: MutationCtx, args: DeleteForCurrentUserHandlerArgs) => {
  const user = await resolveUser(ctx)
  return recordTaskWriteWithoutUndo(
    ctx,
    { userId: user._id, actor: { kind: 'you' }, taskId: args.taskId, summary: (title) => `Deleted '${title}'` },
    () => deleteForUserInner(ctx, user, args),
  )
}

export const deleteForCurrentUser = mutation({
  args: {
    taskId: v.string(),
    occurrenceDueTime: v.optional(v.number()),
    deleteAllNext: v.optional(v.boolean()),
  },
  handler: deleteForCurrentUserHandler,
})

export const deleteForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
    occurrenceDueTime: v.optional(v.number()),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return deleteForUserInner(ctx, user, {
      taskId: args.taskId,
      occurrenceDueTime: args.occurrenceDueTime,
    })
  },
})

export const archiveForCurrentUserHandler = async (ctx: MutationCtx, args: ArchiveForCurrentUserHandlerArgs) => {
  const user = await resolveUser(ctx)
  return clickWrite(ctx, user, 'delete_task', args, () => archiveForUserInner(ctx, user, args))
}

export const archiveForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
    occurrenceDueTime: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return archiveForUserInner(ctx, user, {
      taskId: args.taskId,
      occurrenceDueTime: args.occurrenceDueTime,
    })
  },
})

export const archiveForCurrentUser = mutation({
  args: {
    taskId: v.string(),
    occurrenceDueTime: v.optional(v.number()),
    archiveAllNext: v.optional(v.boolean()),
  },
  handler: archiveForCurrentUserHandler,
})

type UnarchiveForCurrentUserHandlerArgs = UnarchiveForUserArgs

export { unarchiveForUserInner }

export const unarchiveForCurrentUserHandler = async (ctx: MutationCtx, args: UnarchiveForCurrentUserHandlerArgs) => {
  const user = await resolveUser(ctx)
  return clickWrite(ctx, user, 'unarchive_task', args, () => unarchiveForUserInner(ctx, user, args))
}

export const getUnarchiveScopeForCurrentUser = query({
  args: { taskId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return getUnarchiveScopeForTask(ctx, user, args.taskId)
  },
})

export const unarchiveForCurrentUser = mutation({
  args: {
    taskId: v.string(),
  },
  handler: unarchiveForCurrentUserHandler,
})

export const unarchiveForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return unarchiveForUserInner(ctx, user, { taskId: args.taskId })
  },
})

export const pauseSeriesForCurrentUser = mutation({
  args: { taskId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return clickWrite(ctx, user, 'pause_series', args, () => pauseForUserInner(ctx, user, args.taskId))
  },
})

export const reenableSeriesForCurrentUser = mutation({
  args: { taskId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return clickWrite(ctx, user, 'reenable_series', args, () => reenableForUserInner(ctx, user, args.taskId))
  },
})

const userForWrite = async (ctx: MutationCtx, userId: Id<'users'>) => {
  const user = await ctx.db.get(userId)
  if (!user) throw new ConvexError('User not found')
  return user
}

export const pauseSeriesForUser = internalMutation({
  args: { userId: v.id('users'), taskId: v.string(), scope: v.optional(toolScopeValidator) },
  returns: v.any(),
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    return pauseForUserInner(ctx, await userForWrite(ctx, args.userId), args.taskId)
  },
})

export const reenableSeriesForUser = internalMutation({
  args: { userId: v.id('users'), taskId: v.string(), scope: v.optional(toolScopeValidator) },
  returns: v.any(),
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    return reenableForUserInner(ctx, await userForWrite(ctx, args.userId), args.taskId)
  },
})

export const markAsCompletedHandler = async (ctx: MutationCtx, args: MarkAsCompletedHandlerArgs) => {
  const user = await resolveUser(ctx)
  return clickWrite(ctx, user, 'complete_task', args, () => markAsCompletedForUserInner(ctx, user, args))
}

export const markAsCompletedForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
    occurrenceDueTime: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return markAsCompletedForUserInner(ctx, user, {
      taskId: args.taskId,
      occurrenceDueTime: args.occurrenceDueTime,
    })
  },
})

export const markAsCompleted = mutation({
  args: {
    taskId: v.string(),
    occurrenceDueTime: v.optional(v.number()),
  },
  handler: markAsCompletedHandler,
})

export const markAsUncompletedHandler = async (ctx: MutationCtx, args: MarkAsUncompletedHandlerArgs) => {
  const user = await resolveUser(ctx)
  return clickWrite(ctx, user, 'uncomplete_task', args, () => uncompleteForUserInner(ctx, user, args))
}

export const markAsUncompleted = mutation({
  args: {
    taskId: v.string(),
    occurrenceDueTime: v.optional(v.number()),
  },
  handler: markAsUncompletedHandler,
})

export const uncompleteForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
    occurrenceDueTime: v.optional(v.number()),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return uncompleteForUserInner(ctx, user, {
      taskId: args.taskId,
      occurrenceDueTime: args.occurrenceDueTime,
    })
  },
})

export const skipNextOccurrenceHandler = async (ctx: MutationCtx, args: SkipNextOccurrenceHandlerArgs) => {
  const user = await resolveUser(ctx)
  return recordTaskWriteWithoutUndo(
    ctx,
    {
      userId: user._id,
      actor: { kind: 'you' },
      taskId: args.taskId,
      summary: (title) => `Skipped an occurrence of '${title}'`,
    },
    () => skipOccurrenceForUserInner(ctx, user, args),
  )
}

export const skipNextOccurrence = mutation({
  args: {
    taskId: v.string(),
    occurrenceDueTime: v.optional(v.number()),
  },
  handler: skipNextOccurrenceHandler,
})

export const skipOccurrenceForUser = internalMutation({
  args: {
    userId: v.id('users'),
    taskId: v.string(),
    scope: v.optional(toolScopeValidator),
    occurrenceDueTime: v.optional(v.number()),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await assertTaskInScope(ctx, args.scope, args.taskId)
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError('User not found')
    return skipOccurrenceForUserInner(ctx, user, {
      taskId: args.taskId,
      occurrenceDueTime: args.occurrenceDueTime,
    })
  },
})

// ---------------------------------------------------------------------------
// Admin / backend-runtime internal functions
// ---------------------------------------------------------------------------

export const findByGoogleEvent = internalQuery({
  args: {
    ownerId: v.string(),
    fallbackOwnerId: v.optional(v.string()),
    eventId: v.string(),
    seriesId: v.optional(v.string()),
    instanceStartTimeUnix: v.optional(v.number()),
    sourceEventId: v.optional(v.string()),
    recurringEventId: v.optional(v.string()),
    originalStartTimeUnix: v.optional(v.number()),
    eventStartTimeUnix: v.optional(v.number()),
  },
  handler: findByGoogleEventInner,
})

export const createAdmin = internalMutation({
  args: {
    task: v.any(),
    taskWriteOrigin: taskWriteOriginValidator,
  },
  handler: createAdminInner,
})

export const updateAdmin = internalMutation({
  args: {
    taskId: v.string(),
    patch: v.any(),
    cascadeStatus: v.optional(v.boolean()),
    cascadeTeamId: v.optional(v.boolean()),
    taskWriteOrigin: taskWriteOriginValidator,
  },
  handler: updateAdminInner,
})

export const listForBackendHandler = async (
  ctx: any,
  args: {
    ownerId: string
    fallbackOwnerId?: string
    teamIds?: string[]
    status?: string
    priorities?: string[]
    afterDueDate?: number
    beforeDueDate?: number
    completedAt?: number
    beforeCompletedAt?: number
    title?: string
    /** Moves the recurring-expansion window start without filtering persisted tasks; ignored when afterDueDate is set. */
    virtualWindowStart?: number
  },
) => {
  const { ownerId, fallbackOwnerId, teamIds, virtualWindowStart, ...filters } = args
  const allTasks = await loadPlanningTasksForOwners(ctx, {
    ownerCandidates: compact(uniq([ownerId, fallbackOwnerId])),
    teamIds,
    filters,
  })
  return buildPlanningList({ allTasks, filters, virtualWindowStart, nowMs: Date.now() })
}

export const listForBackend = internalQuery({
  args: {
    ownerId: v.string(),
    fallbackOwnerId: v.optional(v.string()),
    teamIds: v.optional(v.array(v.string())),
    status: v.optional(v.string()),
    priorities: v.optional(v.array(v.string())),
    afterDueDate: v.optional(v.number()),
    beforeDueDate: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    beforeCompletedAt: v.optional(v.number()),
    title: v.optional(v.string()),
    virtualWindowStart: v.optional(v.number()),
  },
  handler: listForBackendHandler,
})

export const archiveByGoogleSeries = internalMutation({
  args: {
    seriesId: v.string(),
    ownerId: v.string(),
    fallbackOwnerId: v.optional(v.string()),
    afterTimeMs: v.number(),
  },
  handler: archiveByGoogleSeriesInner,
})

export const reassignCalendarTasks = internalMutation({
  args: {
    ownerId: v.string(),
    fallbackOwnerId: v.optional(v.string()),
    calendarId: v.string(),
    targetTeamId: v.string(),
    googleCalendarId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const n = await reassignCalendarTasksHandler(ctx, args)
    await scheduleDomainEvent(ctx, {
      distinctId: args.ownerId,
      event: 'google_calendar_tasks_reassigned',
      properties: {
        calendar_id: args.calendarId,
        target_team_id: args.targetTeamId,
        affected_task_count: n,
      },
    })
    return n
  },
})

export const upsert = internalMutation({
  args: { task: v.any() },
  handler: upsertInner,
})

export const getByIdAdmin = internalQuery({
  args: { taskId: v.string() },
  handler: async (ctx, args) => findById(ctx, args.taskId),
})

export const createWebSubtaskHandler = async (
  ctx: MutationCtx,
  args: { parentId: string; title: string; createId: string },
) => {
  const title = trim(args.title)
  if (title === '') throw new Error('Title is required')
  const createId = trim(args.createId)
  if (createId === '') throw new Error('createId is required')
  const user = await resolveUser(ctx)
  return createWebSubtaskForOwner(ctx, user, { parentId: args.parentId, title, createId })
}

export const createWebSubtask = mutation({
  args: {
    parentId: v.string(),
    title: v.string(),
    createId: v.string(),
  },
  handler: createWebSubtaskHandler,
})

export const listChildrenForCurrentUserHandler = async (ctx: QueryCtx, args: { baseTaskId: string }) => {
  const identity = await ctx.auth.getUserIdentity()
  if (!identity) return []

  const user = await ctx.db
    .query('users')
    .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
    .unique()
  if (!user) return []

  const parent = await findById(ctx, args.baseTaskId)
  if (!parent) return []

  const teamIds = await getUserTeamIds(ctx, user._id)
  if (!(await userCanReadTask(ctx, user._id as string, parent, teamIds))) return []

  const children = await ctx.db
    .query('tasks')
    .withIndex('by_parentId', (q) => q.eq('parentId', args.baseTaskId))
    .collect()
  const visible = filter(children, (child) => includes(['active', 'completed'], child.status))
  const readable = await Promise.all(
    map(visible, async (child) => ((await userCanReadTask(ctx, user._id as string, child, teamIds)) ? child : null)),
  )
  return canonicalTaskSort(compact(readable))
}

export const listChildrenForCurrentUser = query({
  args: { baseTaskId: v.string() },
  handler: listChildrenForCurrentUserHandler,
})

export const listChildrenByParentId = internalQuery({
  args: { parentId: v.string() },
  handler: async (ctx, args) => {
    const children = await ctx.db
      .query('tasks')
      .withIndex('by_parentId', (q: any) => q.eq('parentId', args.parentId))
      .collect()
    return canonicalTaskSort(children)
  },
})
