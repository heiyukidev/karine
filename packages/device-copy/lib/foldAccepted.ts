import { assign, compact, filter, find, isEmpty, map } from 'lodash'

import type {
  DeviceCopyRecord,
  DeviceCopyRecordKind,
  DeviceCopySnapshot,
  DeviceCopyStore,
  PendingWriteRecord,
} from './deviceCopyStore'
import { kindOfWrite } from './kinds'
import type { Row } from './kinds/kind'
import { reachOf, rowOf } from './paint'
import { computesCard, pruneSettledCardWrites } from './settledCardWrites'

type Holder = { kind: DeviceCopyRecordKind; id: string; row: Row }

const holderOf = (kind: DeviceCopyRecordKind, record: DeviceCopyRecord | undefined): Holder | null =>
  record ? { kind, id: record.id, row: rowOf(record) } : null

/** The Task rows of one kind the write paints: its target, and any other row it reaches. */
const taskHolders = (
  kind: DeviceCopyRecordKind,
  records: readonly DeviceCopyRecord[],
  write: PendingWriteRecord,
): Holder[] => {
  const reaches = reachOf(write)
  if (reaches === null) {
    return compact([
      holderOf(
        kind,
        find(records, (record) => record.id === write.targetId),
      ),
    ])
  }
  return filter(
    map(records, (record) => ({ kind, id: record.id, row: rowOf(record) })),
    (holder) => holder.id === write.targetId || reaches(holder.row),
  )
}

/** The copy rows that hold what the write paints. A Task may be held as a row, as a Series head, or both. */
const holdersOf = (copy: DeviceCopySnapshot, write: PendingWriteRecord): Holder[] => {
  const byId = (records: readonly DeviceCopyRecord[]) => find(records, (record) => record.id === write.targetId)
  if (write.targetKind === 'list') return compact([holderOf('list', byId(copy.lists))])
  if (write.targetKind === 'tag') return compact([holderOf('tag', byId(copy.tags))])
  return [...taskHolders('task', copy.tasks, write), ...taskHolders('seriesHead', copy.seriesHeads, write)]
}

/**
 * An accepted write leaves the outbox, so the copy takes what it painted and shows it until the
 * next load brings the server's rows. A row takes the paint. A Virtual card is no row: the write
 * is kept as a settled card write that paints the card while its head computes it. Then any
 * settled card write whose card the copy no longer computes ends.
 */
export const foldAccepted = (store: DeviceCopyStore, write: PendingWriteRecord, nowMs: number): void => {
  const who = { userId: write.userId, orgId: write.orgId }
  const paint = kindOfWrite(write)?.paint
  const copy = paint ? store.getDeviceCopy(who) : null
  if (paint && copy) {
    const holders = holdersOf(copy, write)
    if (isEmpty(holders) && write.targetKind === 'task' && computesCard(copy, write.targetId, nowMs)) {
      store.settleCardWrite(write)
    }
    for (const { kind, id, row } of holders) {
      const next = paint(row, write)
      if (next === null) {
        store.dropDeviceCopyRecord(assign({ kind, id }, who))
        continue
      }
      store.upsertDeviceCopyRecord(
        assign({ kind, loadedAt: nowMs }, who, {
          record: { id, payload: JSON.stringify(assign({}, next, { id, _id: id })) },
        }),
      )
    }
  }
  pruneSettledCardWrites(store, who, nowMs)
}
