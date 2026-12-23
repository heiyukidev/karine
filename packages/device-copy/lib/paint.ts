import { assign, compact, filter, groupBy, includes, isEmpty, isPlainObject, map, reduce, sortBy } from 'lodash'

import type {
  DeviceCopyRecord,
  PendingWriteRecord,
  PendingWriteStatus,
  PendingWriteTargetKind,
} from './deviceCopyStore'
import { kindOfWrite } from './kinds'
import type { Row } from './kinds/kind'
import { supersededWrites } from './laterWins'

/**
 * The one way a reader shows a write the server has not confirmed: each write's kind paints
 * its target row, and any other row it reaches, oldest first. The list, the opened Task, and the
 * catalog all read through here.
 */

/**
 * The writes that paint rows of one kind in one org, oldest first. A Pending write a later one
 * supersedes is left out, as the drain never sends it (KAR-43).
 */
export const paintingWrites = (
  writes: readonly PendingWriteRecord[],
  args: { orgId: string; targetKind: PendingWriteTargetKind; statuses: readonly PendingWriteStatus[] },
): PendingWriteRecord[] => {
  const ours = filter(writes, (write) => write.orgId === args.orgId && write.targetKind === args.targetKind)
  const superseded = supersededWrites(ours)
  return sortBy(
    filter(ours, (write) => includes(args.statuses, write.status) && !superseded.has(write.id)),
    'createdAt',
  )
}

/** Which other rows the write paints besides its target, or null when it paints only its target. */
export const reachOf = (write: PendingWriteRecord): ((row: Row) => boolean) | null =>
  kindOfWrite(write)?.reach?.(write) ?? null

/**
 * For each row, the writes that paint it, oldest first: those aimed at its id, then any that
 * reach it from another target. Rows are parsed only while some write reaches past its target.
 */
const writesOnRows = (writes: readonly PendingWriteRecord[]) => {
  const byTarget = groupBy(writes, 'targetId')
  const reaching = compact(
    map(writes, (write) => {
      const reaches = reachOf(write)
      return reaches ? { write, reaches } : null
    }),
  )
  return (id: string, row: () => Row): PendingWriteRecord[] => {
    const aimed = byTarget[id] ?? []
    if (isEmpty(reaching)) return aimed
    const parsed = row()
    const reached = map(
      filter(reaching, ({ write, reaches }) => write.targetId !== id && reaches(parsed)),
      'write',
    )
    return isEmpty(reached) ? aimed : sortBy([...aimed, ...reached], 'createdAt')
  }
}

/** The row with each write laid over it in order. Null when a write hides the row. */
export const paintRow = (row: Row, writes: readonly PendingWriteRecord[]): Row | null =>
  reduce(
    writes,
    (painted: Row | null, write) => {
      if (painted === null) return null
      const paint = kindOfWrite(write)?.paint
      return paint ? paint(painted, write) : painted
    },
    assign({}, row),
  )

/**
 * Each row with the writes that paint it. A row no write paints comes back as it was, so a
 * reader that compares identity sees no change.
 */
export const paintRows = <T extends Row>(
  rows: readonly T[],
  writes: readonly PendingWriteRecord[],
  idOf: (row: T) => string,
): T[] => {
  if (isEmpty(writes)) return [...rows]
  const writesOn = writesOnRows(writes)
  const painted: T[] = []
  for (const row of rows) {
    const aimed = writesOn(idOf(row), () => row)
    if (isEmpty(aimed)) {
      painted.push(row)
      continue
    }
    const next = paintRow(row, aimed)
    if (next !== null) painted.push(next as T)
  }
  return painted
}

/** Copy records painted the same way. A painted record carries its id as `id` and `_id`. */
export const paintRecords = (
  records: readonly DeviceCopyRecord[],
  writes: readonly PendingWriteRecord[],
): DeviceCopyRecord[] => {
  if (isEmpty(writes)) return [...records]
  const writesOn = writesOnRows(writes)
  const painted: DeviceCopyRecord[] = []
  for (const record of records) {
    const aimed = writesOn(record.id, () => rowOf(record))
    if (isEmpty(aimed)) {
      painted.push(record)
      continue
    }
    const next = paintRow(rowOf(record), aimed)
    if (next !== null) {
      painted.push({ id: record.id, payload: JSON.stringify(assign({}, next, { id: record.id, _id: record.id })) })
    }
  }
  return painted
}

/** A copy record's payload as a row, or `{}` when it is unreadable. */
export const rowOf = (record: DeviceCopyRecord): Row => {
  try {
    const parsed: unknown = JSON.parse(record.payload)
    return isPlainObject(parsed) ? (parsed as Row) : {}
  } catch {
    return {}
  }
}
