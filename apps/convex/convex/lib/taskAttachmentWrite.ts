import { get } from 'lodash'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { getUserTeamIds } from './auth'
import {
  assertAttachmentCountWithinCap,
  assertUserCanAttachStorageIds,
  buildAttachmentInputsFromStorageIds,
  effectiveAttachmentCount,
  insertAttachmentRowsForTask,
  listAttachmentsForTask,
  nextAttachmentSortOrder,
  prepareStorageIdsForAttach,
  removeTaskAttachmentById,
  resolveAttachmentFields,
  syncTaskImageStorageIdMirror,
} from './taskAttachments'
import { assertUserCanRegisterTaskImageUpload, getTaskImageUploadForStorage } from './taskImageAccess'
import { appendTaskShareHistory } from './taskShare'
import { isTaskOwner, userCanDelegateEdit, userCanEditTaskAttachments } from './taskShareAuthz'
import { enqueueShareUpdateNotify } from './taskShareNotify'
import { getDocById } from './getDocById'

/**
 * Task attachment write module: owns register / add / remove recipes behind one
 * interface. `tasks.ts` mutations and chat register are thin adapters over it.
 * Primitives (resolve, cap, insert, legacy image mirror) stay in `taskAttachments.ts`.
 */

const findById = async (ctx: MutationCtx, taskId: string) => {
  try {
    return await getDocById(ctx, 'tasks', taskId)
  } catch {
    return null
  }
}

const recordDelegateAttachmentChange = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  task: Doc<'tasks'>,
  eventType: 'attachment_add' | 'attachment_remove',
  incrementBy: number,
) => {
  const userId = get(user, '_id') as string
  const isDelegate = !isTaskOwner(userId, task) && (await userCanDelegateEdit(ctx, userId, task))
  if (!isDelegate) {
    return
  }

  await appendTaskShareHistory(ctx, {
    taskId: task._id,
    actorUserId: userId,
    eventType,
    metadata: { count: incrementBy },
  })
  await enqueueShareUpdateNotify(ctx, {
    ownerUserId: task.ownerId,
    taskId: task._id,
    eventType,
    incrementBy,
  })
}

export type RegisterUploadForUserArgs = {
  storageId: Id<'_storage'>
  contentType: string
  fileName?: string
  sizeBytes?: number
}

export type RegisteredUpload = {
  uploadId: Id<'taskImageUploads'>
  contentType: string
  fileName: string
  sizeBytes: number
}

export const registerUploadForUser = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: RegisterUploadForUserArgs,
): Promise<RegisteredUpload> => {
  const fields = await resolveAttachmentFields(ctx, {
    storageId: args.storageId,
    contentType: args.contentType,
    fileName: args.fileName,
    sizeBytes: args.sizeBytes,
  })

  const userId = get(user, '_id') as string
  await assertUserCanRegisterTaskImageUpload(ctx, userId, args.storageId)

  const existing = await getTaskImageUploadForStorage(ctx, args.storageId)
  if (existing) {
    if (!get(existing, 'contentType')) {
      await ctx.db.patch(existing._id, {
        contentType: fields.contentType,
        fileName: fields.fileName,
        sizeBytes: fields.sizeBytes,
      })
    }
    return {
      uploadId: existing._id,
      contentType: fields.contentType,
      fileName: fields.fileName,
      sizeBytes: fields.sizeBytes,
    }
  }

  const uploadId = await ctx.db.insert('taskImageUploads', {
    userId,
    storageId: args.storageId,
    contentType: fields.contentType,
    fileName: fields.fileName,
    sizeBytes: fields.sizeBytes,
    createdAt: Date.now(),
  })
  return {
    uploadId,
    contentType: fields.contentType,
    fileName: fields.fileName,
    sizeBytes: fields.sizeBytes,
  }
}

export type AddAttachmentsForUserArgs = {
  taskId: string
  storageIds: Id<'_storage'>[]
}

export const addAttachmentsForUser = async (ctx: MutationCtx, user: Doc<'users'>, args: AddAttachmentsForUserArgs) => {
  const task = await findById(ctx, args.taskId)
  if (!task) throw new Error('Task not found')

  const userId = get(user, '_id') as string
  const teamIds = await getUserTeamIds(ctx, userId)
  if (!(await userCanEditTaskAttachments(ctx, userId, task, teamIds))) {
    throw new Error('Access denied')
  }

  const existingAttachments = await listAttachmentsForTask(ctx, task._id)
  const storageIds = prepareStorageIdsForAttach(existingAttachments, args.storageIds ?? [], task.imageStorageId)
  if (storageIds.length === 0) {
    return existingAttachments
  }

  assertAttachmentCountWithinCap(effectiveAttachmentCount(existingAttachments, task.imageStorageId), storageIds.length)
  await assertUserCanAttachStorageIds(ctx, userId, storageIds, task.imageStorageId)

  const startSortOrder = nextAttachmentSortOrder(existingAttachments)
  await insertAttachmentRowsForTask(ctx, task._id, buildAttachmentInputsFromStorageIds(storageIds), startSortOrder)
  await syncTaskImageStorageIdMirror(ctx, task._id)

  await recordDelegateAttachmentChange(ctx, user, task, 'attachment_add', storageIds.length)

  return listAttachmentsForTask(ctx, task._id)
}

export type RemoveAttachmentForUserArgs = {
  taskId: string
  attachmentId: Id<'taskAttachments'>
}

export const removeAttachmentForUser = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: RemoveAttachmentForUserArgs,
) => {
  const task = await findById(ctx, args.taskId)
  if (!task) throw new Error('Task not found')

  const userId = get(user, '_id') as string
  const teamIds = await getUserTeamIds(ctx, userId)
  if (!(await userCanEditTaskAttachments(ctx, userId, task, teamIds))) {
    throw new Error('Access denied')
  }

  await removeTaskAttachmentById(ctx, task._id, args.attachmentId)
  await syncTaskImageStorageIdMirror(ctx, task._id)

  await recordDelegateAttachmentChange(ctx, user, task, 'attachment_remove', 1)

  return listAttachmentsForTask(ctx, task._id)
}
