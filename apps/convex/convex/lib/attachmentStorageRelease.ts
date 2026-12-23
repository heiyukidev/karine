import { uniq } from 'lodash'

import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

/**
 * Attachment storage release: a stored file is deleted once nothing points at it.
 *
 * One file can back several references at once: Task attachment rows (a Series copies
 * them onto every occurrence) and the legacy `tasks.imageStorageId` mirror. Callers that
 * drop a reference schedule a release; the release re-checks every reference in its own
 * transaction and only then deletes the file and its upload registrations. Users can upload health or
 * other personal records, so a removed file must not outlive its last reference.
 */

export const isAttachmentStorageReferenced = async (ctx: QueryCtx, storageId: Id<'_storage'>) => {
  const attachment = await ctx.db
    .query('taskAttachments')
    .withIndex('by_storageId', (q) => q.eq('storageId', storageId))
    .first()
  if (attachment) {
    return true
  }
  const legacyImageTask = await ctx.db
    .query('tasks')
    .withIndex('by_imageStorageId', (q) => q.eq('imageStorageId', storageId))
    .first()
  return legacyImageTask !== null
}

/** Deletes the file and its upload registrations when no reference is left. Returns whether it did. */
export const releaseAttachmentStorageIfUnreferenced = async (ctx: MutationCtx, storageId: Id<'_storage'>) => {
  if (await isAttachmentStorageReferenced(ctx, storageId)) {
    return false
  }
  if (await ctx.db.system.get('_storage', storageId)) {
    await ctx.storage.delete(storageId)
  }
  const uploads = await ctx.db
    .query('taskImageUploads')
    .withIndex('by_storageId', (q) => q.eq('storageId', storageId))
    .collect()
  for (const upload of uploads) {
    await ctx.db.delete(upload._id)
  }
  return true
}

/** Call after dropping any reference to these files, in the same mutation. */
export const scheduleAttachmentStorageRelease = async (ctx: MutationCtx, storageIds: Id<'_storage'>[]) => {
  const ids = uniq(storageIds)
  if (ids.length === 0) {
    return
  }
  await ctx.scheduler.runAfter(0, internal.attachmentStorage.releaseIfUnreferenced, { storageIds: ids })
}
