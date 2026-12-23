import { occurrenceId, parseOccurrenceIdentity } from '@karine/types/series'

import type { AcceptedCreate, DeviceCopyStore } from './deviceCopyStore'
import { mapRefs } from './idRefs'
import type { WriteIntent } from './intents'
import { kindOfIntent } from './kinds'

type Who = { userId: string; orgId: string }

/**
 * A screen may still hold a Create id after its create was accepted: an opened Task, a list
 * not yet re-rendered, a picked List or Tag. Each id resolves to the server id it became; a
 * Virtual id resolves its Series root.
 */
export const acceptedIdResolver = (
  store: Pick<DeviceCopyStore, 'getAcceptedCreate'>,
  who: Who,
  now: number,
): ((id: string) => { id: string; accepted: AcceptedCreate | null }) => {
  const accepted = (createId: string) => store.getAcceptedCreate({ ...who, createId, now })
  return (id) => {
    const direct = accepted(id)
    if (direct) return { id: direct.serverId, accepted: direct }
    const identity = parseOccurrenceIdentity(id)
    if (identity?.kind !== 'virtual') return { id, accepted: null }
    const root = accepted(identity.seriesRootId)
    return root
      ? { id: occurrenceId({ kind: 'virtual', seriesRootId: root.serverId, slot: identity.slot }), accepted: root }
      : { id, accepted: null }
  }
}

/**
 * The intent with every accepted Create id at its kind's id paths swapped for the server id.
 * Null when the write aims at a Tag whose create matched an existing Tag's title: like the
 * followers it would have had, it drops, so that Tag is not changed (ADR-0011).
 */
export const resolveAcceptedIds = (
  store: Pick<DeviceCopyStore, 'getAcceptedCreate'>,
  who: Who,
  now: number,
  intent: WriteIntent,
): WriteIntent | null => {
  const kind = kindOfIntent(intent)
  const resolve = acceptedIdResolver(store, who, now)
  let drops = false
  const resolved = mapRefs(intent, kind.idRefs, (id) => {
    const { id: serverId, accepted } = resolve(id)
    if (accepted?.dropsWrites && accepted.targetKind === kind.targetKind) drops = true
    return serverId
  })
  if (drops) return null
  return resolved ?? intent
}
