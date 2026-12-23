import type { RefusalEvent, RefusalFeed } from '@karine/device-copy'
import { filter, forEach, map, reject, some, uniq, without } from 'lodash'

/** ADR-0010 Alert copy, the same phrase as the manage-save chrome. */
export const REFUSED_WRITE_ALERT_TITLE = 'Error'
export const REFUSED_WRITE_ALERT_MESSAGE = 'Could not save. Please try again.'

/** Which refusals a Review stack shows under its cards. */
export type ReviewRefusalMatch = (refusal: RefusalEvent) => boolean

export const isCatchUpRefusal: ReviewRefusalMatch = (refusal) => refusal.intent.type === 'catchUp'

export type ReviewStackRefusalsSnapshot = {
  /** Tasks whose decision the server refused: their cards return (ADR-0010 / ADR-0012). */
  returnedTargetIds: readonly string[]
  /** Of those, the ones refused since this stack opened and not dismissed: they say so under the card. */
  freshTargetIds: readonly string[]
}

/** One open Review stack's refusals. Close it when the stack leaves. */
export type ReviewStackRefusals = {
  subscribe: (onChange: () => void) => () => void
  /** The same object until the feed or a dismiss changes it. */
  snapshot: () => ReviewStackRefusalsSnapshot
  /** The user decided again: refusals of `targetId` so far (or of every card) stop showing as fresh. */
  dismiss: (targetId?: string) => void
  /** Claims what this stack showed and no other open stack still shows, so none of it alerts later. */
  close: () => void
}

/**
 * Where a Refused write shows: under its card on an open Review stack that matches it, or once as the
 * app-wide Alert. One per process; the Alert and every Review stack must share it.
 */
export type RefusalRouting = {
  /** A Review stack opens over its org's feed: refusals it matches show under its cards, not as the Alert. */
  review: (feed: Pick<RefusalFeed, 'subscribe' | 'list' | 'claim'>) => {
    open: (match: ReviewRefusalMatch) => ReviewStackRefusals
  }
  /** True while an open Review stack shows this refusal under its card. */
  shownInline: (refusal: RefusalEvent) => boolean
  /**
   * The app-wide Alert: once for each Refused write that reaches `feed` after this starts, and claims it.
   * Refusals already there are claimed without an Alert. Returns the stop.
   */
  alert: (args: { feed: RefusalFeed; alert: () => void }) => () => void
}

const EMPTY: ReviewStackRefusalsSnapshot = { returnedTargetIds: [], freshTargetIds: [] }

export const openRefusalRouting = (): RefusalRouting => {
  const holds = new Set<ReviewRefusalMatch>()
  const shownInline = (refusal: RefusalEvent) => some([...holds], (hold) => hold(refusal))

  const review: RefusalRouting['review'] = (feed) => ({
    open: (match) => {
      // Only refusals in this stack's feed: another org's refusal is not under these cards.
      const hold: ReviewRefusalMatch = (refusal) =>
        match(refusal) && some(feed.list(), (listed) => listed.writeId === refusal.writeId)
      // Held before anything can wake the Alert listener, so it never sees a refusal this stack shows.
      holds.add(hold)
      // Seeded at open: what was refused before this stack opened is not news under its cards.
      const seen = new Set(map(feed.list(), (refusal) => refusal.writeId))
      const listeners = new Set<() => void>()
      let version = 0
      let cached: { list: RefusalEvent[]; version: number; value: ReviewStackRefusalsSnapshot } | null = null

      const matched = () => filter(feed.list(), match)
      const snapshot = (): ReviewStackRefusalsSnapshot => {
        if (!holds.has(hold)) return EMPTY
        const list = feed.list()
        if (cached && cached.list === list && cached.version === version) return cached.value
        const refused = filter(list, match)
        const value = {
          returnedTargetIds: uniq(
            map(
              filter(refused, (refusal) => refusal.targetKind === 'task'),
              (refusal) => refusal.targetId,
            ),
          ),
          freshTargetIds: uniq(
            map(
              reject(refused, (refusal) => seen.has(refusal.writeId)),
              (refusal) => refusal.targetId,
            ),
          ),
        }
        cached = { list, version, value }
        return value
      }

      return {
        subscribe: (onChange) => {
          listeners.add(onChange)
          const unsubscribe = feed.subscribe(onChange)
          return () => {
            listeners.delete(onChange)
            unsubscribe()
          }
        },
        snapshot,
        dismiss: (targetId) => {
          forEach(matched(), (refusal) => {
            if (targetId === undefined || refusal.targetId === targetId) seen.add(refusal.writeId)
          })
          version += 1
          forEach([...listeners], (listener) => listener())
        },
        close: () => {
          if (!holds.has(hold)) return
          const others = without([...holds], hold)
          // Claimed while still held, so the Alert listener that each claim wakes skips the rest.
          forEach(
            filter(feed.list(), (refusal) => hold(refusal) && !some(others, (other) => other(refusal))),
            (refusal) => feed.claim(refusal.writeId),
          )
          holds.delete(hold)
        },
      }
    },
  })

  const alert: RefusalRouting['alert'] = ({ feed, alert }) => {
    let seeded = false
    let scanning = false
    const scan = () => {
      // Each claim wakes this listener again; the outer pass already covers what it would see.
      if (scanning) return
      scanning = true
      const unclaimed = reject(feed.list(), shownInline)
      forEach(unclaimed, (refusal) => feed.claim(refusal.writeId))
      scanning = false
      if (seeded) forEach(unclaimed, () => alert())
      seeded = true
    }
    const unsubscribe = feed.subscribe(scan)
    scan()
    return unsubscribe
  }

  return { review, shownInline, alert }
}
