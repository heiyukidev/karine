import { occurrenceWriteArgs } from '@karine/types/series'
import { get, includes, reject, trim } from 'lodash'

/**
 * A card whose decision was refused is waiting again: it leaves the handled set, and its old id
 * leaves the progress total, since the card can return under a new id (an occurrence card of a
 * Task that became a Series meanwhile). Cards match by the Task their decision wrote to.
 */
export const snapshotAfterCatchUpRefusal = <
  S extends { handledIds: ReadonlySet<string>; admittedIds: ReadonlySet<string> },
>(
  snapshot: S,
  returnTargetIds: readonly string[],
): S => {
  if (returnTargetIds.length === 0) return snapshot
  const waiting = (id: string) => includes(returnTargetIds, catchUpCardTargetId(id))
  return {
    ...snapshot,
    handledIds: new Set(reject([...snapshot.handledIds], waiting)),
    admittedIds: new Set(reject([...snapshot.admittedIds], waiting)),
  }
}

/** Under the returned card: the server refused a Review decision, usually because the card changed meanwhile. */
export const REVIEW_DECISION_REFUSED_ERROR = "That decision didn't save. The card may have changed, so pick again."

/** The Task a card's Review decision writes to: an occurrence card writes to its Series. */
export const catchUpCardTargetId = (cardId: string): string => trim(get(occurrenceWriteArgs(cardId), 'baseTaskId'))
