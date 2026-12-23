import { compact, filter, find, includes, map, maxBy, omit, some, sortBy, toLower, trim, uniq } from 'lodash'
import { ConvexError } from 'convex/values'
import {
  ALLOWED_FILE_CONTENT_TYPES,
  ALLOWED_IMAGE_CONTENT_TYPES,
  canAttachFile,
  inferAttachmentKind,
  MAX_ATTACHMENT_BYTES,
  MAX_TASK_ATTACHMENTS,
} from '@karine/task-logic/attachments'

import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { scheduleAttachmentStorageRelease } from './attachmentStorageRelease'
import { assertUserCanSetTaskImageStorageId, getTaskImageUploadForStorage } from './taskImageAccess'

export { getTaskAttachmentForStorage, taskHasAttachmentStorage } from './taskAttachmentStorage'

export {
  MAX_ATTACHMENT_BYTES,
  MAX_TASK_ATTACHMENTS,
  ALLOWED_IMAGE_CONTENT_TYPES,
  ALLOWED_FILE_CONTENT_TYPES,
  inferAttachmentKind,
}

export type TaskAttachmentKind = 'image' | 'file'

export type TaskAttachmentInput = {
  storageId: Id<'_storage'>
  contentType?: string
  fileName?: string
  sizeBytes?: number
}

type StorageMeta = {
  contentType?: string
  size: number
}

export const assertAllowedAttachmentContentType = (contentType: string, fileName?: string) => {
  const result = canAttachFile({ contentType, fileName })
  if (!result.ok) {
    throw new ConvexError('attachment_content_type_not_allowed')
  }
}

export const assertAttachmentSizeWithinCap = (sizeBytes: number | undefined) => {
  if (sizeBytes !== undefined && sizeBytes > MAX_ATTACHMENT_BYTES) {
    throw new ConvexError('attachment_file_too_large')
  }
}

export const assertAttachmentSizeKnown = (sizeBytes: number | undefined) => {
  if (sizeBytes === undefined || sizeBytes <= 0) {
    throw new ConvexError('attachment_size_unknown')
  }
}

const GENERIC_CONTENT_TYPES = ['', 'application/octet-stream', 'binary/octet-stream']

/** The stored file's own type, or undefined when storage only knows it as generic bytes (served as a download). */
const specificStoredContentType = (contentType: string | undefined): string | undefined => {
  if (contentType === undefined) return undefined
  return includes(GENERIC_CONTENT_TYPES, trim(toLower(contentType).split(';')[0])) ? undefined : contentType
}

export const getStorageMeta = async (ctx: QueryCtx, storageId: Id<'_storage'>): Promise<StorageMeta | null> => {
  const meta = await ctx.db.system.get('_storage', storageId)
  if (!meta) {
    return null
  }
  return {
    contentType: meta.contentType,
    size: meta.size,
  }
}

export const listAttachmentsForTask = async (ctx: QueryCtx, taskId: Id<'tasks'>) =>
  sortBy(
    await ctx.db
      .query('taskAttachments')
      .withIndex('by_taskId_and_sortOrder', (q) => q.eq('taskId', taskId))
      .collect(),
    (row) => row.sortOrder,
  )

export const countAttachmentsForTask = async (ctx: QueryCtx, taskId: Id<'tasks'>) => {
  const rows = await ctx.db
    .query('taskAttachments')
    .withIndex('by_taskId', (q) => q.eq('taskId', taskId))
    .collect()
  return rows.length
}

export const effectiveAttachmentCount = (
  attachments: Doc<'taskAttachments'>[],
  legacyImageStorageId?: Id<'_storage'>,
) => {
  if (!legacyImageStorageId || some(attachments, (row) => row.storageId === legacyImageStorageId)) {
    return attachments.length
  }
  return attachments.length + 1
}

export const assertAttachmentCountWithinCap = (existingCount: number, adding: number) => {
  if (existingCount + adding > MAX_TASK_ATTACHMENTS) {
    throw new ConvexError('attachment_count_exceeded')
  }
}

export const resolveAttachmentFields = async (
  ctx: QueryCtx,
  input: TaskAttachmentInput,
): Promise<{
  storageId: Id<'_storage'>
  kind: TaskAttachmentKind
  contentType: string
  fileName: string
  sizeBytes: number
}> => {
  const meta = await getStorageMeta(ctx, input.storageId)
  if (!meta) {
    throw new ConvexError('attachment_storage_not_found')
  }

  assertAttachmentSizeKnown(meta.size)

  const upload = await getTaskImageUploadForStorage(ctx, input.storageId)
  const fileName = input.fileName ?? upload?.fileName
  const servedType = specificStoredContentType(meta.contentType)
  const result = canAttachFile({
    // Storage serves a file with the type it was uploaded with, so that type is the one that must pass.
    contentType: servedType ?? input.contentType ?? upload?.contentType,
    fileName: servedType ? undefined : fileName,
    byteSize: meta.size,
  })
  if (!result.ok) {
    if (result.reason === 'file_too_large') {
      throw new ConvexError('attachment_file_too_large')
    }
    throw new ConvexError('attachment_content_type_not_allowed')
  }

  return {
    storageId: input.storageId,
    kind: result.kind,
    contentType: result.contentType,
    fileName: fileName ?? (result.kind === 'image' ? 'image' : 'file'),
    sizeBytes: meta.size,
  }
}

export const assertLegacyMirrorStorageIsImage = async (ctx: QueryCtx, storageId: Id<'_storage'>) => {
  const fields = await resolveAttachmentFields(ctx, { storageId })
  if (fields.kind !== 'image') {
    throw new ConvexError('image_storage_not_image')
  }
  return fields
}

export const dedupeStorageIds = (storageIds: Id<'_storage'>[]) => uniq(storageIds)

export const prepareStorageIdsForAttach = (
  existingAttachments: Doc<'taskAttachments'>[],
  storageIds: Id<'_storage'>[],
  legacyImageStorageId?: Id<'_storage'>,
) => {
  const existingStorageIds = new Set(
    compact([...map(existingAttachments, (row) => row.storageId), legacyImageStorageId]),
  )
  return filter(dedupeStorageIds(storageIds), (storageId) => !existingStorageIds.has(storageId))
}

const shiftAttachmentSortOrders = async (ctx: MutationCtx, attachments: Doc<'taskAttachments'>[], delta: number) => {
  for (const row of sortBy(attachments, (attachment) => -attachment.sortOrder)) {
    await ctx.db.patch(row._id, { sortOrder: row.sortOrder + delta })
  }
}

const reservePrimaryAttachmentSlot = async (ctx: MutationCtx, attachments: Doc<'taskAttachments'>[]) => {
  const slot0 = find(attachments, (row) => row.sortOrder === 0)
  if (slot0 && slot0.kind !== 'image') {
    await shiftAttachmentSortOrders(ctx, attachments, 1)
  }
}

export const firstImageStorageIdBySortOrder = (attachments: Doc<'taskAttachments'>[]) => {
  const firstImage = find(
    sortBy(attachments, (row) => row.sortOrder),
    (row) => row.kind === 'image',
  )
  return firstImage?.storageId
}

export const insertAttachmentRowsForTask = async (
  ctx: MutationCtx,
  taskId: Id<'tasks'>,
  inputs: TaskAttachmentInput[],
  startSortOrder: number,
) => {
  const now = Date.now()
  const ids: Id<'taskAttachments'>[] = []
  for (const [index, input] of inputs.entries()) {
    const fields = await resolveAttachmentFields(ctx, input)
    const id = await ctx.db.insert('taskAttachments', {
      taskId,
      storageId: fields.storageId,
      kind: fields.kind,
      contentType: fields.contentType,
      fileName: fields.fileName,
      sizeBytes: fields.sizeBytes,
      sortOrder: startSortOrder + index,
      createdAt: now,
    })
    ids.push(id)
  }
  return ids
}

const promoteAttachmentToPrimary = async (
  ctx: MutationCtx,
  attachments: Doc<'taskAttachments'>[],
  target: Doc<'taskAttachments'>,
) => {
  if (target.sortOrder === 0) {
    return
  }

  const reordered = [
    target,
    ...filter(
      sortBy(attachments, (row) => row.sortOrder),
      (row) => row._id !== target._id,
    ),
  ]
  for (const [index, row] of reordered.entries()) {
    if (row.sortOrder !== index) {
      await ctx.db.patch(row._id, { sortOrder: index })
    }
  }
}

export const syncPrimaryImageAttachmentMirror = async (
  ctx: MutationCtx,
  taskId: Id<'tasks'>,
  imageStorageId: Id<'_storage'> | undefined | null,
  previousImageStorageId?: Id<'_storage'>,
) => {
  let attachments = await listAttachmentsForTask(ctx, taskId)
  const mirrorCandidates = filter(
    attachments,
    (row) =>
      row.kind === 'image' && (previousImageStorageId ? row.storageId === previousImageStorageId : row.sortOrder === 0),
  )

  if (imageStorageId === undefined || imageStorageId === null) {
    await deleteAttachmentRows(ctx, mirrorCandidates)
    return
  }

  const existingAttachment = find(attachments, (row) => row.storageId === imageStorageId)
  if (existingAttachment) {
    if (existingAttachment.kind !== 'image') {
      throw new ConvexError('image_storage_not_image')
    }
    await promoteAttachmentToPrimary(ctx, attachments, existingAttachment)
    return
  }

  await deleteAttachmentRows(ctx, mirrorCandidates)

  attachments = await listAttachmentsForTask(ctx, taskId)
  await reservePrimaryAttachmentSlot(ctx, attachments)

  const fields = await assertLegacyMirrorStorageIsImage(ctx, imageStorageId)
  await ctx.db.insert('taskAttachments', {
    taskId,
    storageId: fields.storageId,
    kind: fields.kind,
    contentType: fields.contentType,
    fileName: fields.fileName,
    sizeBytes: fields.sizeBytes,
    sortOrder: 0,
    createdAt: Date.now(),
  })
}

export const syncTaskImageStorageIdMirror = async (ctx: MutationCtx, taskId: Id<'tasks'>) => {
  const attachments = await listAttachmentsForTask(ctx, taskId)
  const nextImageStorageId = firstImageStorageIdBySortOrder(attachments)
  await ctx.db.patch(taskId, { imageStorageId: nextImageStorageId, updatedAt: Date.now() })
  return nextImageStorageId
}

export const assertUserCanAttachStorageIds = async (
  ctx: MutationCtx,
  userId: string,
  storageIds: Id<'_storage'>[],
  existingImageStorageId?: Id<'_storage'>,
) => {
  for (const storageId of storageIds) {
    await assertUserCanSetTaskImageStorageId(ctx, userId, storageId, existingImageStorageId)
  }
}

export const nextAttachmentSortOrder = (attachments: Doc<'taskAttachments'>[]) => {
  const maxSort = maxBy(attachments, (row) => row.sortOrder)?.sortOrder
  return maxSort === undefined ? 0 : maxSort + 1
}

export const ensureLegacyImageAttachmentBackfillRow = async (ctx: MutationCtx, task: Doc<'tasks'>) => {
  if (!task.imageStorageId) {
    return false
  }

  const attachments = await listAttachmentsForTask(ctx, task._id)
  if (some(attachments, (row) => row.storageId === task.imageStorageId)) {
    return false
  }

  await reservePrimaryAttachmentSlot(ctx, attachments)

  const fields = await resolveAttachmentFields(ctx, { storageId: task.imageStorageId })
  if (fields.kind !== 'image') {
    return false
  }
  await ctx.db.insert('taskAttachments', {
    taskId: task._id,
    storageId: fields.storageId,
    kind: fields.kind,
    contentType: fields.contentType,
    fileName: fields.fileName,
    sizeBytes: fields.sizeBytes,
    sortOrder: 0,
    createdAt: task._creationTime,
  })
  return true
}

export const copyAttachmentsToTask = async (ctx: MutationCtx, sourceTaskId: Id<'tasks'>, targetTaskId: Id<'tasks'>) => {
  const sourceAttachments = await listAttachmentsForTask(ctx, sourceTaskId)
  if (sourceAttachments.length === 0) {
    return 0
  }

  const now = Date.now()
  for (const row of sourceAttachments) {
    await ctx.db.insert('taskAttachments', {
      taskId: targetTaskId,
      storageId: row.storageId,
      kind: row.kind,
      contentType: row.contentType,
      fileName: row.fileName,
      sizeBytes: row.sizeBytes,
      sortOrder: row.sortOrder,
      createdAt: now,
    })
  }
  return sourceAttachments.length
}

/** Every attachment row delete goes through here so the stored file is released once unused. */
const deleteAttachmentRows = async (ctx: MutationCtx, rows: Doc<'taskAttachments'>[]) => {
  for (const row of rows) {
    await ctx.db.delete(row._id)
  }
  await scheduleAttachmentStorageRelease(
    ctx,
    map(rows, (row) => row.storageId),
  )
}

export const deleteAllAttachmentsForTask = async (ctx: MutationCtx, taskId: Id<'tasks'>) => {
  const attachments = await listAttachmentsForTask(ctx, taskId)
  await deleteAttachmentRows(ctx, attachments)
  return attachments.length
}

/**
 * Every Task delete goes through here. It drops both kinds of file reference a Task holds, its attachment
 * rows and the legacy `imageStorageId`, and schedules their release; the release keeps any file another
 * row still references (ADR-0022).
 */
export const deleteTaskWithAttachments = async (ctx: MutationCtx, taskId: Id<'tasks'>) => {
  const task = await ctx.db.get(taskId)
  const attachments = await listAttachmentsForTask(ctx, taskId)
  for (const row of attachments) {
    await ctx.db.delete(row._id)
  }
  await ctx.db.delete(taskId)
  await scheduleAttachmentStorageRelease(
    ctx,
    compact([...map(attachments, (row) => row.storageId), task?.imageStorageId]),
  )
}

export const insertTaskCopyingAttachments = async (
  ctx: MutationCtx,
  sourceTaskId: Id<'tasks'>,
  taskPayload: Record<string, unknown>,
  options?: { imageStorageId?: Id<'_storage'> | null },
) => {
  const sourceTask = await ctx.db.get(sourceTaskId)
  if (sourceTask) {
    await ensureLegacyImageAttachmentBackfillRow(ctx, sourceTask)
  }

  const payload = omit(taskPayload, ['imageStorageId'])
  const newId = await ctx.db.insert('tasks', payload as never)
  await copyAttachmentsToTask(ctx, sourceTaskId, newId)

  const imageOverride = options?.imageStorageId
  if (imageOverride !== undefined) {
    await syncPrimaryImageAttachmentMirror(ctx, newId, imageOverride)
    if (imageOverride) {
      await ctx.db.patch(newId, { imageStorageId: imageOverride, updatedAt: Date.now() })
    } else {
      await syncTaskImageStorageIdMirror(ctx, newId)
    }
    return newId
  }

  await syncTaskImageStorageIdMirror(ctx, newId)
  return newId
}

export const buildAttachmentInputsFromStorageIds = (storageIds: Id<'_storage'>[]): TaskAttachmentInput[] =>
  map(storageIds, (storageId) => ({ storageId }))

export const attachmentStorageIdsFromInputs = (inputs: TaskAttachmentInput[]) =>
  compact(map(inputs, (input) => input.storageId))

export const removeTaskAttachmentById = async (
  ctx: MutationCtx,
  taskId: Id<'tasks'>,
  attachmentId: Id<'taskAttachments'>,
) => {
  const attachment = await ctx.db.get(attachmentId)
  if (!attachment || attachment.taskId !== taskId) {
    throw new ConvexError('attachment_not_found')
  }
  await deleteAttachmentRows(ctx, [attachment])
  return attachment
}
