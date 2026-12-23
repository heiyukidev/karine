import { assign, get, isEmpty, isPlainObject, pickBy, trim } from 'lodash'

import type { PendingWriteRecord } from '../deviceCopyStore'
import type { IntentOf, WriteResult } from '../intents'
import type { TaskServer } from '../pendingWriteCloud'
import { defineKind, dropRefusedCreate, payloadOf, type CommitContext, type Kind, type Row } from './kind'

/** Lists and Tags: the catalog an org's Tasks point at. */
type CatalogTarget = 'list' | 'tag'
type IdKey = 'listId' | 'tagId'

const idKeyOf = (target: CatalogTarget): IdKey => (target === 'list' ? 'listId' : 'tagId')

export const NO_ORG_MESSAGE = 'Choose an organization before saving this list.'

const storedPatch = (write: PendingWriteRecord): Row | null => {
  const patch: unknown = get(payloadOf(write), 'patch')
  return isPlainObject(patch) ? (patch as Row) : null
}

/** The stored List or Tag id: the payload's, else the row's target. */
export const storedTargetId = (write: PendingWriteRecord, idKey: IdKey): string =>
  trim(trim(String(get(payloadOf(write), idKey) ?? '')) || write.targetId)

/**
 * A rename or other field change on a List or Tag. Edits to one row fold into one Pending
 * write, and paint lays the patch over the row.
 */
export function catalogEditKind<T extends 'editList' | 'editTag', Args extends object>(spec: {
  targetKind: CatalogTarget
  intent: T
  /** The intent's id and patch. */
  read: (intent: IntentOf<T>) => { targetId: string; patch: unknown }
  /** Convex args from the stored id and patch. */
  args: (targetId: string, patch: Row) => Args
  send: (server: TaskServer, args: Args) => Promise<unknown>
}): Kind<T> {
  const idKey = idKeyOf(spec.targetKind)
  return defineKind({
    action: 'edit',
    targetKind: spec.targetKind,
    intent: spec.intent,
    idRefs: [idKey],

    commit: (ctx: CommitContext, intent: IntentOf<T>): WriteResult => {
      const read = spec.read(intent)
      const targetId = trim(read.targetId)
      if (ctx.userId === '' || ctx.orgId === '' || targetId === '' || !isPlainObject(read.patch)) {
        return { ok: false, reason: 'forbidden' }
      }
      const patch = pickBy(read.patch as Row, (value) => value !== undefined)
      if (isEmpty(patch)) return { ok: true }
      ctx.put({
        id: `pending:edit:${spec.targetKind}:${targetId}:${ctx.now}`,
        targetKind: spec.targetKind,
        targetId,
        action: 'edit',
        payload: { [idKey]: targetId, patch },
        merge: (previous, next, existing) => ({
          [idKey]: existing.targetId,
          patch: assign({}, isPlainObject(previous.patch) ? previous.patch : {}, next.patch),
        }),
      })
      return { ok: true }
    },

    intentOf: (write) =>
      ({ type: spec.intent, [idKey]: write.targetId, patch: assign({}, storedPatch(write) ?? {}) }) as IntentOf<T>,

    paint: (row, write) => assign({}, row, storedPatch(write) ?? {}),

    decode: (write) => {
      const patch = storedPatch(write)
      const targetId = storedTargetId(write, idKey)
      return patch && targetId !== '' ? spec.args(targetId, patch) : null
    },
    send: spec.send,
  })
}

/**
 * Deletes a List or Tag. Aimed at a refused Create id it drops that id locally. Paint hides
 * the row, and the server no longer having it counts as done.
 */
export function catalogDeleteKind<T extends 'deleteList' | 'deleteTag'>(spec: {
  targetKind: CatalogTarget
  intent: T
  targetIdOf: (intent: IntentOf<T>) => string
  send: (server: TaskServer, targetId: string) => Promise<unknown>
}): Kind<T> {
  const idKey = idKeyOf(spec.targetKind)
  return defineKind({
    action: 'delete',
    targetKind: spec.targetKind,
    intent: spec.intent,
    idRefs: [idKey],

    commit: (ctx: CommitContext, intent: IntentOf<T>): WriteResult => {
      const targetId = trim(spec.targetIdOf(intent))
      if (ctx.userId === '' || ctx.orgId === '' || targetId === '') return { ok: false, reason: 'forbidden' }
      if (dropRefusedCreate(ctx, spec.targetKind, targetId)) return { ok: true }
      ctx.put({
        id: `pending:delete:${spec.targetKind}:${targetId}:${ctx.now}`,
        targetKind: spec.targetKind,
        targetId,
        action: 'delete',
        payload: { [idKey]: targetId },
      })
      return { ok: true }
    },

    intentOf: (write) => {
      const targetId = storedTargetId(write, idKey)
      return targetId === '' ? null : ({ type: spec.intent, [idKey]: targetId } as IntentOf<T>)
    },

    paint: () => null,

    decode: (write) => {
      const targetId = storedTargetId(write, idKey)
      return targetId === '' ? null : targetId
    },
    send: spec.send,
    goneIsDone: true,
  })
}
