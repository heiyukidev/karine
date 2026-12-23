import { v } from 'convex/values'

import { internalMutation } from './_generated/server'
import { releaseAttachmentStorageIfUnreferenced } from './lib/attachmentStorageRelease'

export const releaseIfUnreferenced = internalMutation({
  args: { storageIds: v.array(v.id('_storage')) },
  returns: v.null(),
  handler: async (ctx, { storageIds }) => {
    for (const storageId of storageIds) {
      await releaseAttachmentStorageIfUnreferenced(ctx, storageId)
    }
    return null
  },
})
