import { assign, filter, find, forEach, get, isPlainObject, some } from 'lodash'

import {
  PENDING_CREATE_ACTION,
  PENDING_DELETE_ACTION,
  type DeviceCopyStore,
  type PendingWriteRecord,
} from './deviceCopyStore'
import { refsIn, type IdRefs } from './idRefs'
import { PendingWriteWait, type Settlement } from './kinds/kind'
import { supersededWrites, touchesWholeTarget } from './laterWins'

export type PendingWriteVacuumStore = Pick<
  DeviceCopyStore,
  | 'listPendingWrites'
  | 'markPendingWriteAccepted'
  | 'markPendingWriteRefused'
  | 'dropPendingWritesForTarget'
  | 'replacePendingWritePayload'
  | 'dropDeviceCopyRecord'
  | 'remapAcceptedCreate'
>

export type PendingWriteVacuumPorts = {
  store: PendingWriteVacuumStore
  cloud: {
    apply: (write: PendingWriteRecord) => Promise<Settlement>
  }
  /** Lays an accepted write on its copy row, so the change shows until the next load brings it. */
  fold: (write: PendingWriteRecord) => void
  /** Where a stored write may hold another entity's Create id. */
  idRefsOf: (write: Pick<PendingWriteRecord, 'targetKind' | 'action'>) => IdRefs
  attachments: {
    uploadForWrite: (write: PendingWriteRecord) => Promise<PendingWriteRecord>
  }
  net: {
    /** Calls onChange with the current value, then on each change. */
    subscribeOnline: (onChange: (online: boolean) => void) => () => void
  }
  /** Stamps an accepted create. Defaults to the system clock. */
  now?: () => number
  /** Runs the drain off the Capture call stack. */
  defer?: (work: () => void) => void
  /** Runs work after ms; returns a cancel. Schedules the retry of a write left waiting. Defaults to setTimeout. */
  after?: (ms: number, work: () => void) => () => void
  sleep?: (ms: number) => Promise<void>
  maxAttempts?: number
}

export type PendingWriteVacuum = {
  /** Session live — drain while online. Release on sign-out. */
  hold: (args: { userId: string }) => { release: () => void }
  /** Fire-and-forget after enqueue. Capture does not await this. */
  nudge: () => void
  /** Resolves when the held pass finishes. Does not start a pass. */
  whenIdle: () => Promise<void>
  __debugDrainOnce: () => Promise<void>
}

const isBlockingCreate = (other: PendingWriteRecord, write: PendingWriteRecord): boolean =>
  other.id !== write.id &&
  other.orgId === write.orgId &&
  other.action === PENDING_CREATE_ACTION &&
  (other.status === 'pending' || other.status === 'refused')

/**
 * An edit or delete aimed at a Create id stays put until that create is accepted or dropped.
 * A write whose payload names another entity's Create id at its kind's id paths waits too.
 */
const waitingOnCreate = (write: PendingWriteRecord, all: PendingWriteRecord[], idRefs: IdRefs): boolean => {
  const waitsOn = (id: string): boolean => some(all, (other) => other.targetId === id && isBlockingCreate(other, write))
  if (write.action !== PENDING_CREATE_ACTION && waitsOn(write.targetId)) return true
  return some(refsIn(write.payload, idRefs), waitsOn)
}

const hasDrainSubmitted = (write: PendingWriteRecord): boolean => {
  try {
    const parsed: unknown = JSON.parse(write.payload)
    if (!isPlainObject(parsed)) return false
    return get(parsed, 'drainSubmitted') === true
  } catch {
    return false
  }
}

const withDrainSubmitted = (payload: string): string => {
  try {
    const parsed: unknown = JSON.parse(payload)
    if (!isPlainObject(parsed)) return payload
    if (get(parsed, 'drainSubmitted') === true) return payload
    return JSON.stringify(assign({}, parsed as object, { drainSubmitted: true }))
  } catch {
    return payload
  }
}

type DrainOutcome = 'progressed' | 'skip' | 'stop'

const FIRST_RETRY_MS = 1_000
const LAST_RETRY_MS = 60_000

const afterTimeout = (ms: number, work: () => void): (() => void) => {
  const handle = setTimeout(work, ms)
  return () => {
    clearTimeout(handle)
  }
}

export function createPendingWriteVacuum(ports: PendingWriteVacuumPorts): PendingWriteVacuum {
  const defer =
    ports.defer ??
    ((work: () => void) => {
      queueMicrotask(work)
    })
  const after = ports.after ?? afterTimeout

  let holdToken = 0
  let heldUserId: string | null = null
  let online = false
  let queued = false
  let draining = false
  let again = false
  let running: Promise<void> | null = null
  let unsubscribeNet: (() => void) | null = null
  /** Writes skipped this pass after a transient failure. Cleared at the start of each pass. */
  let skippedThisPass = new Set<string>()
  /** Writes already attempted this pass. Cleared at the start of each pass. */
  let triedThisPass = new Set<string>()
  let idleResolvers: Array<() => void> = []
  /** A pass left a write waiting or skipped. Only a backoff, a new write, reconnect, or a new hold sends it again. */
  let leftBehind = false
  let retryMs = FIRST_RETRY_MS
  let cancelRetry: (() => void) | null = null

  const settleIdle = (): void => {
    if (draining || queued || running !== null) return
    const pending = idleResolvers
    idleResolvers = []
    forEach(pending, (resolve) => {
      resolve()
    })
  }

  const pendingForHeld = (): PendingWriteRecord[] => {
    if (heldUserId === null) return []
    return filter(ports.store.listPendingWrites({ userId: heldUserId }), (write) => write.status === 'pending')
  }

  const stillHeld = (userId: string): boolean => heldUserId === userId && online

  const onTransientOrWait = (write: PendingWriteRecord, error: unknown): DrainOutcome => {
    if (!stillHeld(write.userId)) return 'stop'
    leftBehind = true
    if (error instanceof PendingWriteWait) return 'stop'
    // Transport / retryable errors leave the write pending; skip it for the rest of this pass.
    skippedThisPass.add(write.id)
    return 'skip'
  }

  const dropPendingDeleteForTarget = (userId: string, targetId: string): void => {
    const deleteWrite = find(
      ports.store.listPendingWrites({ userId }),
      (write) => write.targetId === targetId && write.action === PENDING_DELETE_ACTION && write.status === 'pending',
    )
    if (!deleteWrite) return
    ports.store.markPendingWriteAccepted({
      userId: deleteWrite.userId,
      writeId: deleteWrite.id,
      payloadVersion: deleteWrite.payloadVersion,
    })
  }

  const drainHead = async (): Promise<DrainOutcome> => {
    const writes = pendingForHeld()
    const all = heldUserId === null ? [] : ports.store.listPendingWrites({ userId: heldUserId })
    const next = find(
      writes,
      (write) =>
        !waitingOnCreate(write, all, ports.idRefsOf(write)) &&
        !skippedThisPass.has(write.id) &&
        !triedThisPass.has(write.id),
    )
    if (!next) return 'stop'
    triedThisPass.add(next.id)

    const sameTarget = filter(writes, (write) => write.targetId === next.targetId)
    const createStillPending = find(sameTarget, (write) => write.action === PENDING_CREATE_ACTION)
    const deleteBeforeAccept = find(sameTarget, (write) => write.action === PENDING_DELETE_ACTION)
    // Never-submitted create + delete: drop locally (ADR-0008). In-flight create keeps both.
    if (createStillPending && deleteBeforeAccept && !hasDrainSubmitted(createStillPending)) {
      ports.store.dropPendingWritesForTarget({ userId: next.userId, targetId: next.targetId })
      ports.store.dropDeviceCopyRecord({
        userId: next.userId,
        orgId: next.orgId,
        kind: next.targetKind,
        id: next.targetId,
      })
      forEach(sameTarget, (write) => {
        skippedThisPass.delete(write.id)
        triedThisPass.delete(write.id)
      })
      return 'progressed'
    }

    // KAR-43: of a delete and a write it covers on one accepted target, the later wins and the
    // earlier is never sent. The readers paint by the same rule (create path handled above).
    if (!createStillPending) {
      const superseded = supersededWrites(sameTarget)
      forEach(sameTarget, (write) => {
        if (!superseded.has(write.id)) return
        ports.store.markPendingWriteAccepted({
          userId: write.userId,
          writeId: write.id,
          payloadVersion: write.payloadVersion,
        })
        skippedThisPass.delete(write.id)
        triedThisPass.delete(write.id)
      })
      if (superseded.has(next.id)) return 'progressed'
    }

    let uploaded = next
    const startedVersion = next.payloadVersion
    try {
      uploaded = await ports.attachments.uploadForWrite(next)
    } catch (error) {
      return onTransientOrWait(next, error)
    }
    if (!stillHeld(next.userId)) return 'stop'

    // Snapshot the version we actually send. Upload may rewrite the payload; a
    // mid-flight coalesce bumps version and must not be clobbered or deleted.
    let sentVersion = startedVersion
    let toApply = uploaded
    if (uploaded.payload !== next.payload) {
      const current = find(ports.store.listPendingWrites({ userId: next.userId }), (write) => write.id === next.id)
      if (current && current.status === 'pending' && current.payloadVersion === startedVersion) {
        ports.store.replacePendingWritePayload({
          userId: next.userId,
          writeId: next.id,
          payload: uploaded.payload,
        })
        sentVersion = startedVersion + 1
        toApply = { ...uploaded, payloadVersion: sentVersion }
      } else {
        toApply = { ...uploaded, payloadVersion: startedVersion }
      }
    }

    // Persist drainSubmitted before the create hits the cloud so a mid-flight
    // delete does not wipe an already-submitted create (ADR-0008).
    if (next.action === PENDING_CREATE_ACTION) {
      const flagged = withDrainSubmitted(toApply.payload)
      if (flagged !== toApply.payload) {
        const current = find(ports.store.listPendingWrites({ userId: next.userId }), (write) => write.id === next.id)
        if (current && current.status === 'pending' && current.payloadVersion === sentVersion) {
          ports.store.replacePendingWritePayload({
            userId: next.userId,
            writeId: next.id,
            payload: flagged,
          })
          sentVersion = sentVersion + 1
          toApply = { ...toApply, payload: flagged, payloadVersion: sentVersion }
        }
      }
    }

    let result: Settlement
    try {
      result = await ports.cloud.apply(toApply)
    } catch (error) {
      return onTransientOrWait(next, error)
    }
    if (!stillHeld(next.userId)) return 'stop'

    if (result === 'refused') {
      ports.store.markPendingWriteRefused({ userId: next.userId, writeId: next.id })
      // Do not send a delete at the Create id after a refused create.
      if (next.action === PENDING_CREATE_ACTION) {
        dropPendingDeleteForTarget(next.userId, next.targetId)
      }
      return 'progressed'
    }

    if (typeof result === 'object') {
      if (next.action === PENDING_CREATE_ACTION) {
        // Remap device-copy + followers and delete the create row in one store
        // transaction so a crash cannot leave createId rewritten to the server id.
        // Tag title-match accept drops color/archive/delete followers (ADR-0011).
        ports.store.remapAcceptedCreate({
          userId: next.userId,
          orgId: next.orgId,
          createId: next.targetId,
          serverId: result.serverId,
          targetKind: next.targetKind,
          writeId: next.id,
          payloadVersion: sentVersion,
          dropFollowers: next.targetKind === 'tag' && result.acceptKind === 'titleMatch',
          idRefsOf: ports.idRefsOf,
          acceptedAt: (ports.now ?? Date.now)(),
        })
        return 'progressed'
      }
    }

    ports.fold(toApply)
    // Deletes only when payloadVersion still matches what we sent.
    ports.store.markPendingWriteAccepted({
      userId: next.userId,
      writeId: next.id,
      payloadVersion: sentVersion,
    })
    // A card delete or a cut keeps the Series head: only a delete of the whole target drops its row.
    if (next.action === PENDING_DELETE_ACTION && touchesWholeTarget(next)) {
      ports.store.dropDeviceCopyRecord({
        userId: next.userId,
        orgId: next.orgId,
        kind: next.targetKind,
        id: next.targetId,
      })
    }
    return 'progressed'
  }

  const stopRetry = (): void => {
    cancelRetry?.()
    cancelRetry = null
  }

  const scheduleRetry = (): void => {
    if (cancelRetry !== null) return
    const delay = retryMs
    retryMs = Math.min(retryMs * 2, LAST_RETRY_MS)
    cancelRetry = after(delay, () => {
      cancelRetry = null
      kick()
    })
  }

  const drainLoop = async (): Promise<void> => {
    do {
      again = false
      leftBehind = false
      skippedThisPass = new Set()
      triedThisPass = new Set()
      while (heldUserId !== null && online) {
        const outcome = await drainHead()
        if (outcome === 'stop') break
      }
    } while (again && heldUserId !== null && online)
    if (heldUserId === null || !online) return
    if (leftBehind) {
      scheduleRetry()
      return
    }
    stopRetry()
    retryMs = FIRST_RETRY_MS
  }

  const kick = (): void => {
    if (heldUserId === null || !online) return
    if (draining || queued) {
      again = true
      return
    }
    queued = true
    defer(() => {
      queued = false
      if (heldUserId === null || !online) {
        settleIdle()
        return
      }
      draining = true
      running = drainLoop().finally(() => {
        draining = false
        running = null
        settleIdle()
      })
    })
  }

  return {
    hold: ({ userId }) => {
      unsubscribeNet?.()
      stopRetry()
      retryMs = FIRST_RETRY_MS
      const token = holdToken + 1
      holdToken = token
      heldUserId = userId
      online = false
      unsubscribeNet = ports.net.subscribeOnline((nextOnline) => {
        if (holdToken !== token) return
        // The phone's client reports online again on every request it sends. Only coming online drains.
        const cameOnline = nextOnline && !online
        online = nextOnline
        if (cameOnline) kick()
      })
      return {
        release: () => {
          if (holdToken !== token) return
          holdToken += 1
          heldUserId = null
          online = false
          stopRetry()
          unsubscribeNet?.()
          unsubscribeNet = null
        },
      }
    },
    nudge: () => {
      kick()
    },
    whenIdle: () =>
      new Promise<void>((resolve) => {
        if (!draining && !queued && running === null) {
          resolve()
          return
        }
        idleResolvers.push(resolve)
      }),
    __debugDrainOnce: async () => {
      kick()
      await Promise.resolve()
      const current = running
      if (current) await current
    },
  }
}
