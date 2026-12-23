import { filter, forEach, get, groupBy, includes, map, some } from 'lodash'

import { PENDING_CREATE_ACTION, PENDING_DELETE_ACTION, type PendingWriteRecord } from './deviceCopyStore'
import { kindOfWrite } from './kinds'
import { numberOrUndefined, payloadOf, WHOLE_TARGET, type Span } from './kinds/kind'

/**
 * KAR-43: a delete is a write with a time. Of two Pending writes on one target where a delete
 * covers what the other touches, the later one wins and the earlier one is never sent. The
 * drain sends by this rule and the readers paint by it, so what the phone shows offline is what
 * the server ends with.
 */

/** The slots a write touches: its kind says, or one slot when it names one, or the whole target. */
const spanOf = (write: PendingWriteRecord): Span => {
  const declared = kindOfWrite(write)?.span?.(write)
  if (declared) return declared
  const slot = numberOrUndefined(get(payloadOf(write), 'occurrenceDueTime'))
  return slot === undefined ? WHOLE_TARGET : { from: slot, to: slot }
}

const covers = (outer: Span, inner: Span): boolean => outer.from <= inner.from && inner.to <= outer.to

type Spanned = { write: PendingWriteRecord; span: Span; isDelete: boolean }

/** True when one of the two is a delete that takes everything the other touches. */
const contend = (a: Spanned, b: Spanned): boolean =>
  (a.isDelete && covers(a.span, b.span)) || (b.isDelete && covers(b.span, a.span))

const losersOnOneTarget = (writes: readonly PendingWriteRecord[]): PendingWriteRecord[] => {
  if (some(writes, (write) => write.action === PENDING_CREATE_ACTION)) return []
  const spanned = map(writes, (write) => ({
    write,
    span: spanOf(write),
    isDelete: write.action === PENDING_DELETE_ACTION,
  }))
  const laterContends = (earlier: Spanned) =>
    some(spanned, (other) => other.write.createdAt > earlier.write.createdAt && contend(earlier, other))
  const standingDeletes = filter(spanned, (each) => each.isDelete && !laterContends(each))
  const loses = (each: Spanned): boolean =>
    each.isDelete
      ? !includes(standingDeletes, each)
      : some(
          standingDeletes,
          (deleted) => deleted.write.createdAt > each.write.createdAt && covers(deleted.span, each.span),
        )
  return map(filter(spanned, loses), 'write')
}

/**
 * The Pending writes a later write on the same target supersedes. A target with a Pending
 * create is left to the create rules (ADR-0008).
 */
export const supersededWrites = (writes: readonly PendingWriteRecord[]): Set<string> => {
  const superseded = new Set<string>()
  const pending = filter(writes, (write) => write.status === 'pending')
  forEach(groupBy(pending, 'targetId'), (onTarget) => {
    if (onTarget.length < 2) return
    forEach(losersOnOneTarget(onTarget), (write) => superseded.add(write.id))
  })
  return superseded
}

/** True when the write touches its whole target, not one slot or the slots from one on. */
export const touchesWholeTarget = (write: PendingWriteRecord): boolean => {
  const span = spanOf(write)
  return span.from === WHOLE_TARGET.from && span.to === WHOLE_TARGET.to
}
