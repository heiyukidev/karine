import { filter, find, get, isPlainObject, trim } from 'lodash'
import { parseOccurrenceIdentity } from '@karine/types/series'

import type { DeviceCopyStore, PendingWriteRecord } from './deviceCopyStore'
import { payloadOf, type Row } from './kinds/kind'
import { paintingWrites, paintRow, reachOf } from './paint'

export type OpenedTaskRawSource = 'live' | 'device' | 'none'

export type ResolveOpenedTaskRawArgs = {
  /** Convex get result: undefined while loading, null when missing, else the live row. */
  live: unknown
  store: Pick<DeviceCopyStore, 'getDeviceCopy' | 'listPendingWrites'>
  userId: string
  orgId: string
  /** Convex get / Device-copy row id (base Task id, including a Create id). */
  taskId: string
  /** Route id as opened; a Virtual id may resolve to the Series head instead of the root row. */
  openedTaskId?: string
}

export type ResolveOpenedTaskRawResult = {
  raw: unknown | null
  source: OpenedTaskRawSource
  isLoading: boolean
}

/** Read one Task payload from the Device copy, or null when missing / unreadable. */
export function readDeviceCopyTaskRaw(args: {
  store: Pick<DeviceCopyStore, 'getDeviceCopy'>
  userId: string
  orgId: string
  taskId: string
}): unknown | null {
  const userId = trim(args.userId)
  const orgId = trim(args.orgId)
  const taskId = trim(args.taskId)
  if (userId === '' || orgId === '' || taskId === '') return null
  const record = find(get(args.store.getDeviceCopy({ userId, orgId }), 'tasks') ?? [], (row) => row.id === taskId)
  if (!record) return null
  try {
    return JSON.parse(record.payload)
  } catch {
    return null
  }
}

/**
 * The form saves what it opens, so a write the server refused for a slot or a Virtual card
 * would reach the Series with the next save (ADR-0017). A refused edit on a row stays (ADR-0010).
 */
const feedsOpenedForm = (write: PendingWriteRecord, openedTaskId: string | undefined): boolean => {
  if (write.status === 'pending') return true
  if (write.status !== 'refused') return false
  const isVirtual = get(parseOccurrenceIdentity(openedTaskId ?? ''), 'kind') === 'virtual'
  return !isVirtual && typeof get(payloadOf(write), 'occurrenceDueTime') !== 'number'
}

/** After a peel the root row is a settled member; the head holds the live Series (ADR-0017). */
const liveHeadOfVirtual = (args: ResolveOpenedTaskRawArgs): unknown | null => {
  if (get(parseOccurrenceIdentity(args.openedTaskId ?? ''), 'kind') !== 'virtual') return null
  if (get(args.live ?? readDeviceCopyTaskRaw(args), 'status') === 'active') return null
  const copy = args.store.getDeviceCopy({ userId: trim(args.userId), orgId: trim(args.orgId) })
  const record = find(get(copy, 'seriesHeads') ?? [], (row) => row.id === trim(args.taskId))
  if (!record) return null
  try {
    const head: unknown = JSON.parse(record.payload)
    return get(head, 'status') === 'active' ? head : null
  } catch {
    return null
  }
}

/**
 * Prefer a live Convex row when present. Otherwise fall back to the Device copy
 * so a Create-id (or any Device-copy Task) can open while Convex is loading or
 * has no row yet. This Task's Pending and Refused writes, and any that reach it from
 * another target, paint the chosen base the way the list paints it. With no writes the base comes back as the same object.
 */
export function resolveOpenedTaskRaw(args: ResolveOpenedTaskRawArgs): ResolveOpenedTaskRawResult {
  const userId = trim(args.userId)
  const orgId = trim(args.orgId)
  const taskId = trim(args.taskId)
  const feeding =
    userId !== '' && orgId !== '' && taskId !== ''
      ? filter(
          paintingWrites(args.store.listPendingWrites({ userId }), {
            orgId,
            targetKind: 'task',
            statuses: ['pending', 'refused'],
          }),
          (write) => feedsOpenedForm(write, args.openedTaskId),
        )
      : []
  const painted = (base: unknown): unknown | null => {
    const row = isPlainObject(base) ? (base as Row) : {}
    const writes = filter(feeding, (write) => write.targetId === taskId || (reachOf(write)?.(row) ?? false))
    return writes.length === 0 ? base : paintRow(row, writes)
  }

  const live = liveHeadOfVirtual(args) ?? args.live
  if (live !== undefined && live !== null) {
    return { raw: painted(live), source: 'live', isLoading: false }
  }

  const device = readDeviceCopyTaskRaw({
    store: args.store,
    userId: args.userId,
    orgId: args.orgId,
    taskId: args.taskId,
  })
  if (device !== null) {
    return { raw: painted(device), source: 'device', isLoading: false }
  }
  if (args.live === undefined) {
    return { raw: null, source: 'none', isLoading: true }
  }
  return { raw: null, source: 'none', isLoading: false }
}
