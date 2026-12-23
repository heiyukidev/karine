import { filter, map, some } from 'lodash'
import { ConvexError } from 'convex/values'

import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { getUserTeamIds } from './auth'
import { taskHasAttachmentStorage } from './taskAttachmentStorage'
import { userCanReadTask } from './taskShareAuthz'
import { getDocById } from './getDocById'

export type TaskImageUrlFailureReason = 'no_upload_row' | 'access_denied' | 'storage_url_failed'

export const getTaskImageUploadForStorage = async (ctx: QueryCtx, storageId: Id<'_storage'>) =>
  ctx.db
    .query('taskImageUploads')
    .withIndex('by_storageId', (q) => q.eq('storageId', storageId))
    .first()

/** Same row shape as migrations/backfillTaskImageUploads.ts */
export const ensureTaskImageUploadRecord = async (ctx: MutationCtx, task: Doc<'tasks'>) => {
  if (!task.imageStorageId) {
    return false
  }
  const existing = await getTaskImageUploadForStorage(ctx, task.imageStorageId)
  if (existing) {
    return false
  }
  await ctx.db.insert('taskImageUploads', {
    userId: task.ownerId,
    storageId: task.imageStorageId,
    createdAt: task._creationTime,
  })
  return true
}

export const ensureTaskImageUploadForTaskIfAllowed = async (
  ctx: MutationCtx,
  userId: string,
  taskId: string,
  orgId?: string,
): Promise<boolean> => {
  const task = await getDocById(ctx, 'tasks', taskId)
  if (!task) {
    return false
  }
  const teamIdsForTaskAccess = await getUserTeamIds(ctx, userId, orgId)
  if (!(await userCanReadTask(ctx, userId, task, teamIdsForTaskAccess))) {
    return false
  }
  await ensureTaskImageUploadRecord(ctx, task)
  return true
}

export const userHasRegisteredTaskImageUpload = async (ctx: QueryCtx, userId: string, storageId: Id<'_storage'>) => {
  const upload = await getTaskImageUploadForStorage(ctx, storageId)
  return upload?.userId === userId
}

const taskLinksStorageForTeamRead = async (
  ctx: QueryCtx,
  task: Doc<'tasks'>,
  storageId: Id<'_storage'>,
): Promise<boolean> => {
  if (task.imageStorageId === storageId) {
    return true
  }
  return taskHasAttachmentStorage(ctx, task._id, storageId)
}

export const userCanAccessTaskImageStorage = async (
  ctx: QueryCtx,
  userId: string,
  storageId: Id<'_storage'>,
  teamIds: string[],
  taskId?: string,
): Promise<boolean> => {
  if (await userHasRegisteredTaskImageUpload(ctx, userId, storageId)) {
    return true
  }

  if (!taskId) {
    return false
  }

  const upload = await getTaskImageUploadForStorage(ctx, storageId)
  if (!upload) {
    return false
  }

  const task = await getDocById(ctx, 'tasks', taskId)
  if (!task || !(await taskLinksStorageForTeamRead(ctx, task, storageId))) {
    return false
  }

  return await userCanReadTask(ctx, userId, task, teamIds)
}

export const assertUserCanRegisterTaskImageUpload = async (
  ctx: QueryCtx,
  userId: string,
  storageId: Id<'_storage'>,
) => {
  // Concurrent register calls can both pass before either inserts; last writer wins.
  const existing = await getTaskImageUploadForStorage(ctx, storageId)
  if (existing) {
    if (existing.userId !== userId) {
      throw new ConvexError('image_storage_access_denied')
    }
    return
  }

  const referencingTasks = await ctx.db
    .query('tasks')
    .withIndex('by_imageStorageId', (q) => q.eq('imageStorageId', storageId))
    .collect()

  if (some(referencingTasks, (task) => task.ownerId !== userId)) {
    throw new ConvexError('image_storage_access_denied')
  }

  const referencingAttachments = await ctx.db
    .query('taskAttachments')
    .withIndex('by_storageId', (q) => q.eq('storageId', storageId))
    .collect()

  const attachmentTaskIds = filter(
    map(referencingAttachments, (row) => row.taskId),
    Boolean,
  )
  const attachmentTasks = await Promise.all(map(attachmentTaskIds, (id) => ctx.db.get(id)))
  if (some(attachmentTasks, (task) => task && task.ownerId !== userId)) {
    throw new ConvexError('image_storage_access_denied')
  }
}

export const assertUserCanSetTaskImageStorageId = async (
  ctx: MutationCtx,
  userId: string,
  storageId: Id<'_storage'>,
  existingImageStorageId?: Id<'_storage'>,
) => {
  if (existingImageStorageId === storageId) {
    return
  }

  const upload = await getTaskImageUploadForStorage(ctx, storageId)
  if (!upload || upload.userId !== userId) {
    throw new ConvexError('image_storage_access_denied')
  }
}

export const resolveTaskImageUrlIfAllowed = async (
  ctx: QueryCtx,
  userId: string,
  storageId: Id<'_storage'>,
  teamIds: string[],
  taskId?: string,
): Promise<{ url: string | null; reason?: TaskImageUrlFailureReason }> => {
  const upload = await getTaskImageUploadForStorage(ctx, storageId)

  if (upload?.userId === userId) {
    const url = (await ctx.storage.getUrl(storageId)) ?? null
    return url ? { url } : { url: null, reason: 'storage_url_failed' }
  }

  if (!taskId) {
    return { url: null, reason: 'access_denied' }
  }

  if (!upload) {
    return { url: null, reason: 'no_upload_row' }
  }

  const task = await getDocById(ctx, 'tasks', taskId)
  if (!task || !(await taskLinksStorageForTeamRead(ctx, task, storageId))) {
    return { url: null, reason: 'access_denied' }
  }

  if (!(await userCanReadTask(ctx, userId, task, teamIds))) {
    return { url: null, reason: 'access_denied' }
  }

  const url = (await ctx.storage.getUrl(storageId)) ?? null
  return url ? { url } : { url: null, reason: 'storage_url_failed' }
}

export const getTaskImageUrlIfAllowed = async (
  ctx: QueryCtx,
  userId: string,
  storageId: Id<'_storage'>,
  teamIds: string[],
  taskId?: string,
): Promise<string | null> => {
  const { url } = await resolveTaskImageUrlIfAllowed(ctx, userId, storageId, teamIds, taskId)
  return url
}

export const assertTaskImageExportAllowed = async (
  ctx: QueryCtx,
  userId: string,
  storageId: Id<'_storage'>,
  teamIds: string[],
  taskId: string,
): Promise<void> => {
  const task = await getDocById(ctx, 'tasks', taskId)
  if (!task || !(await userCanReadTask(ctx, userId, task, teamIds))) {
    throw new ConvexError('image_storage_access_denied')
  }

  if (!(await taskLinksStorageForTeamRead(ctx, task, storageId))) {
    throw new ConvexError('image_storage_access_denied')
  }

  const allowed = await userCanAccessTaskImageStorage(ctx, userId, storageId, teamIds, taskId)
  if (!allowed) {
    throw new ConvexError('image_storage_access_denied')
  }
}
