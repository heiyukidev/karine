import { expandSeriesSlotCards } from '@karine/task-logic/pipeline'
import { filter, get, isEmpty, map, trim } from 'lodash'

import type { DeviceCopySnapshot, DeviceCopyStore } from './deviceCopyStore'
import { rowOf } from './paint'

/**
 * A Virtual card is computed from its Series head on each read, so the copy never holds it as a
 * row. A write the server accepted on a card is kept beside the copy and paints the card for as
 * long as the copy computes it. The rules that end any card end it: the head's exceptions skip
 * its slot, or a settled member holds the slot. The copy's rows alone decide, never a write
 * still in the outbox, so a complete the server later refuses brings the edited card back.
 */
const cardIdsOf = (copy: DeviceCopySnapshot, nowMs: number): Set<string> =>
  new Set(
    map(
      expandSeriesSlotCards({
        heads: map(copy.seriesHeads, rowOf),
        members: map([...copy.tasks, ...copy.materializedOccurrences], rowOf),
        nowMs,
      }),
      (card) => trim(String(get(card, '_id') || get(card, 'id') || '')),
    ),
  )

/** True when the copy computes a card with this id now. */
export const computesCard = (copy: DeviceCopySnapshot, cardId: string, nowMs: number): boolean =>
  cardIdsOf(copy, nowMs).has(cardId)

/** Drops each settled card write whose card the copy no longer computes. */
export const pruneSettledCardWrites = (
  store: DeviceCopyStore,
  who: { userId: string; orgId: string },
  nowMs: number,
): void => {
  const settled = store.listSettledCardWrites(who)
  if (isEmpty(settled)) return
  const copy = store.getDeviceCopy(who)
  const cardIds = copy ? cardIdsOf(copy, nowMs) : new Set<string>()
  const ended = filter(settled, (write) => !cardIds.has(write.targetId))
  if (isEmpty(ended)) return
  store.dropSettledCardWrites({ userId: who.userId, orgId: who.orgId, writeIds: map(ended, 'id') })
}
