import { get } from 'lodash'

import type { Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

/** Attachment-storage identity lookups. Image-access and write/list/cap both import this; they must not import each other. */

export const getTaskAttachmentForStorage = async (ctx: QueryCtx, storageId: Id<'_storage'>) =>
  ctx.db
    .query('taskAttachments')
    .withIndex('by_storageId', (q) => q.eq('storageId', storageId))
    .first()

export const taskHasAttachmentStorage = async (
  ctx: QueryCtx,
  taskId: Id<'tasks'>,
  storageId: Id<'_storage'>,
): Promise<boolean> => {
  const attachment = await getTaskAttachmentForStorage(ctx, storageId)
  return get(attachment, 'taskId') === taskId
}
