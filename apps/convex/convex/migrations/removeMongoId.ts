import { filter, size } from 'lodash'
import { v } from 'convex/values'
import { internalMutation } from '../_generated/server'

export const removeMongoIds = internalMutation({
  args: { table: v.string() },
  handler: async (ctx, args) => {
    const docs = await (ctx.db as any).query(args.table).collect()
    const docsWithMongoId = filter(docs, (doc: any) => doc.mongoId !== undefined)

    for (const doc of docsWithMongoId) {
      await (ctx.db as any).patch(doc._id, { mongoId: undefined })
    }

    return { patched: size(docsWithMongoId) }
  },
})
