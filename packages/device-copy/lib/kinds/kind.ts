import { assign, filter, find, forEach, get, includes, isArray, isPlainObject, isString, trim } from 'lodash'

import type {
  DeviceCopyStore,
  PendingWriteRecord,
  PendingWriteStatus,
  PendingWriteTargetKind,
} from '../deviceCopyStore'
import type { IntentOf, IntentType, WriteIntent, WriteResult } from '../intents'
import type { IdRefs } from '../idRefs'
import type { TaskServer } from '../pendingWriteCloud'

/** A Device copy row or a live row, as readers see it. */
export type Row = Record<string, unknown>

/** The Series slots a write touches, both ends included. The whole target spans every slot. */
export type Span = { from: number; to: number }

export const WHOLE_TARGET: Span = { from: -Infinity, to: Infinity }

/** The drain stops and leaves the write pending. A missing session uses this. */
export class PendingWriteWait extends Error {
  constructor(message = 'Pending write is waiting') {
    super(message)
    this.name = 'PendingWriteWait'
  }
}

/** The server's answer to one Pending write. A create's accept carries the id the server gave it. */
export type Settlement =
  | 'accepted'
  | 'refused'
  | {
      status: 'accepted'
      serverId: string
      /** Tag create only: Create-id hit vs title match (ADR-0011). */
      acceptKind?: 'createId' | 'titleMatch'
    }

/** What a kind's commit reads and writes. `who` is trimmed; a kind decides what empty means. */
export type CommitContext = {
  store: DeviceCopyStore
  userId: string
  orgId: string
  now: number
  newCreateId: () => string
  /** The Task row as the list paints it now: the copy row plus its Pending and Refused writes. */
  paintedTask: (taskId: string) => Row
  /** Puts one Pending write on the outbox (see `putWrite`). */
  put: (write: PutWrite) => void
}

/**
 * One kind of Pending write: the `(action, targetKind)` pair on disk, and everything the
 * Device copy does with it. A kind file declares this once; nothing else switches on actions.
 */
export type KindSpec<T extends IntentType | null, Args> = {
  action: string
  targetKind: PendingWriteTargetKind
  /** The intent this kind commits. Null for a kind an older bundle queued that nothing commits now. */
  intent: T
  /** Paths, the same in the intent and its payload, that may hold a Create id. `[]` marks an array of ids. */
  idRefs: IdRefs
  /** Local commit: the copy row a create needs, then one Pending write. */
  commit?: (ctx: CommitContext, intent: IntentOf<Exclude<T, null>>) => WriteResult
  /** The intent a stored row carries, so a Refused write can say what did not save. */
  intentOf: (write: PendingWriteRecord) => WriteIntent | null
  /** How this write shows on its target row before the server has it. Null hides the row. */
  paint?: (row: Row, write: PendingWriteRecord) => Row | null
  /**
   * Rows besides its target that this write paints too, such as the other members of a deleted
   * Series. Null when this write paints only its target, so readers need not look at other rows.
   */
  reach?: (write: PendingWriteRecord) => ((row: Row) => boolean) | null
  /** The slots this write touches, when its payload's `occurrenceDueTime` alone does not say (KAR-43). */
  span?: (write: PendingWriteRecord) => Span | null
  /** Convex args from the stored row. Null when the row cannot be sent: it is refused. */
  decode: (write: PendingWriteRecord) => Args | null
  send: (server: TaskServer, args: Args) => Promise<unknown>
  /** Reads the server's answer. Without it, any answer accepts. */
  settle?: (answer: unknown, args: Args) => Settlement
  /** A delete whose target the server no longer has is done, not refused. */
  goneIsDone?: boolean
  /** Work before the send that may rewrite the payload, such as uploading staged files. */
  prepare?: (write: PendingWriteRecord, server: TaskServer) => Promise<PendingWriteRecord>
}

export type Kind<T extends IntentType | null = IntentType | null> = Omit<
  KindSpec<T, unknown>,
  'decode' | 'send' | 'settle' | 'goneIsDone'
> & {
  /** Sends the row and reads the answer. Throws PendingWriteWait when the session is missing. */
  deliver: (server: TaskServer, write: PendingWriteRecord) => Promise<Settlement>
}

/** A kind as the outbox reads it: by its stored row, with the intent it commits left out. */
export type StoredKind = Omit<Kind, 'commit'>

const messageOf = (error: unknown): string => {
  const data = get(error, 'data')
  const dataText = isString(data) ? data : ''
  const message = error instanceof Error ? error.message : ''
  return trim(`${message} ${dataText}`)
}

const isMissingSession = (text: string): boolean =>
  includes(text, 'Not authenticated') || includes(text, 'User not found')

const isGone = (text: string): boolean =>
  includes(text, 'Task not found') || includes(text, 'Team not found') || includes(text, 'Tag not found')

/**
 * The Convex client resends a mutation until the server answers, so a rejection is the
 * server's answer and sending the same write again gets the same one (ADR-0010). Production
 * redacts plain Error text to "Server Error", so only ConvexError auth messages can wait.
 */
export function defineKind<T extends IntentType | null, Args>(spec: KindSpec<T, Args>): Kind<T> {
  const { decode, send, settle, goneIsDone, ...rest } = spec
  return assign({}, rest, {
    deliver: async (server: TaskServer, write: PendingWriteRecord): Promise<Settlement> => {
      const args = decode(write)
      if (args === null) return 'refused'
      try {
        const answer = await send(server, args)
        return settle ? settle(answer, args) : 'accepted'
      } catch (error) {
        const text = messageOf(error)
        if (isMissingSession(text)) throw new PendingWriteWait(text)
        if (goneIsDone && isGone(text)) return 'accepted'
        return 'refused'
      }
    },
  }) as Kind<T>
}

/** A create's answer: the server's id, or refused when it gave none. */
export const settleCreate = (answer: unknown): Settlement => {
  const serverId = trim(String(get(answer, '_id') ?? ''))
  return serverId === '' ? 'refused' : { status: 'accepted', serverId }
}

/** The stored payload as an object, or `{}` when it is unreadable. */
export const payloadOf = (write: PendingWriteRecord): Row => {
  try {
    const parsed: unknown = JSON.parse(write.payload)
    return isPlainObject(parsed) ? assign({}, parsed as Row) : {}
  } catch {
    return {}
  }
}

/** The stored payload as an object, or null when it is not one. */
export const parsedPayload = (write: PendingWriteRecord): Row | null => {
  try {
    const parsed: unknown = JSON.parse(write.payload)
    return isPlainObject(parsed) ? (parsed as Row) : null
  } catch {
    return null
  }
}

/** Drops undefined fields, keeping key order. */
export const defined = <T extends object>(value: T): T => {
  const out: Row = {}
  forEach(value as Row, (field, key) => {
    if (field !== undefined) out[key] = field
  })
  return out as T
}

export const numberOrUndefined = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined)

export const stringOrUndefined = (value: unknown): string | undefined => (isString(value) ? value : undefined)

/** The row's recurrence with `fields` laid over it. */
export const withRecurrence = (row: Row, fields: Row): Row => {
  const recurrence = isPlainObject(get(row, 'recurrence')) ? assign({}, get(row, 'recurrence')) : {}
  return assign({}, row, { recurrence: assign({}, recurrence, fields) })
}

export const numbersOf = (value: unknown): number[] | undefined =>
  isArray(value) ? filter(value, (item) => typeof item === 'number') : undefined

/** One Pending write to put on the outbox, and how it meets the writes already there. */
export type PutWrite = {
  id: string
  targetKind: PendingWriteTargetKind
  targetId: string
  action: string
  payload: Row
  /** Narrows which writes of this action count as the same write. Defaults to all of them. */
  same?: (write: PendingWriteRecord) => boolean
  /** Folds this write into a Pending one of the same action. Without it, each write stands alone. */
  merge?: (previous: Row, next: Row, existing: PendingWriteRecord) => Row
}

/**
 * A newer write supersedes a Refused one of the same action, so its didn't-save mark goes.
 * Then it folds into a Pending one when the kind merges, or joins the outbox.
 */
export function putWrite(ctx: Pick<CommitContext, 'store' | 'userId' | 'orgId' | 'now'>, put: PutWrite): void {
  const { store, userId, orgId } = ctx
  const sameWrite = (write: PendingWriteRecord, status: PendingWriteStatus): boolean =>
    write.status === status &&
    write.orgId === orgId &&
    write.targetKind === put.targetKind &&
    write.targetId === put.targetId &&
    write.action === put.action &&
    (put.same?.(write) ?? true)
  forEach(
    filter(store.listPendingWrites({ userId }), (write) => sameWrite(write, 'refused')),
    (write) => {
      store.dropPendingWrite({ userId, writeId: write.id })
    },
  )
  const existing = put.merge
    ? find(store.listPendingWrites({ userId }), (write) => sameWrite(write, 'pending'))
    : undefined
  if (existing && put.merge) {
    // Bumps payloadVersion so an in-flight accept cannot delete this newer merge.
    store.replacePendingWritePayload({
      userId,
      writeId: existing.id,
      payload: JSON.stringify(put.merge(payloadOf(existing), put.payload, existing)),
    })
    return
  }
  store.enqueuePendingWrite({
    id: put.id,
    userId,
    orgId,
    targetKind: put.targetKind,
    targetId: put.targetId,
    action: put.action,
    payload: JSON.stringify(put.payload),
    createdAt: ctx.now,
    status: 'pending',
  })
}

/**
 * A delete aimed at a Create id the server refused: the id and every write aimed at it go,
 * since the server never had it. True when that happened.
 */
export function dropRefusedCreate(ctx: CommitContext, targetKind: PendingWriteTargetKind, targetId: string): boolean {
  const { store, userId, orgId } = ctx
  const create = find(
    store.listPendingWrites({ userId }),
    (write) =>
      write.orgId === orgId &&
      write.targetKind === targetKind &&
      write.targetId === targetId &&
      write.action === 'create' &&
      (write.status === 'pending' || write.status === 'refused'),
  )
  if (create?.status !== 'refused') return false
  store.dropPendingWritesForTarget({ userId, targetId })
  store.dropDeviceCopyRecord({ userId, orgId, kind: targetKind, id: targetId })
  return true
}
