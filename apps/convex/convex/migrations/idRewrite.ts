import { v } from 'convex/values'
import { internalMutation, internalQuery } from '../_generated/server'

export const listTable = internalQuery({
  args: { table: v.string() },
  handler: async (ctx, args) => {
    return await (ctx.db as any).query(args.table).collect()
  },
})

export const patchDoc = internalMutation({
  args: {
    table: v.string(),
    docId: v.string(),
    patch: v.any(),
  },
  handler: async (ctx, args) => {
    await (ctx.db as any).patch(args.docId, args.patch)
  },
})

export const patchBatch = internalMutation({
  args: {
    table: v.string(),
    patches: v.array(
      v.object({
        docId: v.string(),
        patch: v.any(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    for (const { docId, patch } of args.patches) {
      await (ctx.db as any).patch(docId, patch)
    }
    return args.patches.length
  },
})
