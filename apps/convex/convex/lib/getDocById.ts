import type { GenericDatabaseReader } from 'convex/server'
import type { DataModel, Doc, TableNames } from '../_generated/dataModel'

/**
 * Loads a document by an id that arrived as a plain string. `ctx.db.get` on a cast string returns a row from
 * whatever table the id belongs to, so a task check could run against a tag or a membership row; normalizing
 * against the expected table first answers null for an id from any other table.
 */
export const getDocById = async <T extends TableNames>(
  ctx: { db: GenericDatabaseReader<DataModel> },
  table: T,
  id: string,
): Promise<Doc<T> | null> => {
  const normalized = ctx.db.normalizeId(table, id)
  if (normalized === null) return null
  return await ctx.db.get(normalized)
}
