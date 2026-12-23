import { filter } from 'lodash'

/**
 * Lists a picker or the drawer may offer: archived Lists stay readable by id but are not listed.
 * `keepId` keeps the List a Task already sits in, so its picker still names it once archived.
 */
export const activeCatalogLists = <T extends { _id: string; isActive?: boolean }>(
  rows: readonly T[],
  keepId?: string,
): T[] => filter(rows, (row) => row.isActive !== false || row._id === keepId)
