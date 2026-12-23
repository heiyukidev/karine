import {
  assign,
  compact,
  filter,
  get,
  includes,
  isArray,
  isEqual,
  isPlainObject,
  keyBy,
  map,
  some,
  sortBy,
  trim,
  uniqBy,
} from 'lodash'
import { fromConvexTaskClient, type ConvexClientTask } from '@karine/task-logic/convex-adapter'
import { expandSeriesSlotCards } from '@karine/task-logic/pipeline'
import { parseOccurrenceIdentity } from '@karine/types/series'
import {
  PENDING_CREATE_ACTION,
  type DeviceCopyEntityKind,
  type DeviceCopyRecord,
  type DeviceCopySnapshot,
  type DeviceCopyStore,
  type PendingWriteRecord,
  type PendingWriteStatus,
} from './deviceCopyStore'
import { paintingWrites, paintRecords } from './paint'
import { pruneSettledCardWrites } from './settledCardWrites'
import type { TaskLane, TaskListQueryArgs, TaskListSurface } from './taskListLane'

export type ListView = {
  id: string
  name: string
  orgId: string
  isDeletable?: boolean
}

export type TagView = {
  id: string
  title: string
}

export type MemoryScope = {
  userId: string
  orgId: string
  surface: TaskListSurface
}

/** A Memory scope reads only the lane's data source and query, never its pipeline. */
export type MemoryLaneScope = {
  userId: string
  orgId: string
  surface: TaskLane
}

export type MemoryLens = {
  status: 'absent' | 'ready'
  loadedAt: number | null
  tasks: ConvexClientTask[]
  lists: ListView[]
  tags: TagView[]
  subscribe: (onChange: () => void) => () => void
}

export type MemoryCommit =
  | { type: 'hydrate'; snapshot: DeviceCopySnapshot }
  | {
      type: 'upsert'
      userId: string
      orgId: string
      kind: DeviceCopyEntityKind
      id: string
      payload: unknown
      loadedAt?: number
    }
  | {
      type: 'remap'
      userId: string
      orgId: string
      kind: DeviceCopyEntityKind
      fromCreateId: string
      toServerId: string
    }

export type DeviceMemory = {
  open: (scope: MemoryLaneScope) => MemoryLens
  commit: (op: MemoryCommit) => void
}

type LensCacheEntry = {
  epoch: number
  lens: MemoryLens
}

const noopUnsubscribe = (): void => undefined

const recordsById = (records: DeviceCopyRecord[]): DeviceCopyRecord[] => sortBy(records, 'id')

const sameBody = (current: DeviceCopySnapshot, next: DeviceCopySnapshot): boolean =>
  isEqual(current.tasks, next.tasks) &&
  isEqual(current.lists, next.lists) &&
  isEqual(current.tags, next.tags) &&
  isEqual(current.seriesHeads, next.seriesHeads) &&
  isEqual(current.materializedOccurrences, next.materializedOccurrences)

const parseTasks = (records: DeviceCopyRecord[]): ConvexClientTask[] =>
  compact(
    map(records, (record) => {
      try {
        return fromConvexTaskClient(JSON.parse(record.payload))
      } catch {
        return null
      }
    }),
  )

const SHARED_INBOX_LANE = 'sharedInbox' as const

export type DeviceCopyLane = typeof SHARED_INBOX_LANE

const copyLaneOf = (payload: unknown): string | null => {
  const lane = get(payload, 'copyLane')
  return typeof lane === 'string' && lane !== '' ? lane : null
}

const copyLaneOfRecord = (record: DeviceCopyRecord): string | null => {
  try {
    return copyLaneOf(JSON.parse(record.payload))
  } catch {
    return null
  }
}

const recordsForDataSource = (
  records: DeviceCopyRecord[],
  dataSource: TaskListSurface['dataSource'],
): DeviceCopyRecord[] => {
  if (dataSource === 'sharedInbox') {
    return filter(records, (record) => copyLaneOfRecord(record) === SHARED_INBOX_LANE)
  }
  return filter(records, (record) => copyLaneOfRecord(record) !== SHARED_INBOX_LANE)
}

const matchesQuery = (task: ConvexClientTask, query: TaskListQueryArgs | 'skip'): boolean => {
  if (query === 'skip') return false
  if (isArray(query.teamIds) && query.teamIds.length > 0 && !includes(query.teamIds, task.teamId)) return false
  if (query.status && task.status !== query.status) return false
  if (isArray(query.tagIds) && query.tagIds.length > 0) {
    const ids = task.tagIds ?? []
    if (!some(query.tagIds, (tagId) => includes(ids, tagId))) return false
  }
  return true
}

const listView = (record: DeviceCopyRecord, orgId: string): ListView | null => {
  try {
    const payload: unknown = JSON.parse(record.payload)
    const id = trim(String(get(payload, '_id') || get(payload, 'id') || record.id))
    if (id === '') return null
    const isDeletable = get(payload, 'isDeletable')
    return assign(
      {
        id,
        name: trim(String(get(payload, 'name') ?? '')),
        orgId: trim(String(get(payload, 'orgId') || orgId)),
      },
      typeof isDeletable === 'boolean' ? { isDeletable } : {},
    )
  } catch {
    return null
  }
}

const tagView = (record: DeviceCopyRecord): TagView | null => {
  try {
    const payload: unknown = JSON.parse(record.payload)
    const id = trim(String(get(payload, '_id') || get(payload, 'id') || record.id))
    if (id === '') return null
    return { id, title: trim(String(get(payload, 'title') ?? get(payload, 'name') ?? '')) }
  } catch {
    return null
  }
}

const scopeKey = (scope: MemoryLaneScope): string =>
  JSON.stringify({
    userId: scope.userId,
    orgId: scope.orgId,
    dataSource: scope.surface.dataSource,
    query: scope.surface.query,
  })

const payloadsOf = (records: DeviceCopyRecord[]): unknown[] =>
  compact(
    map(records, (record) => {
      try {
        return JSON.parse(record.payload) as unknown
      } catch {
        return null
      }
    }),
  )

const taskWrites = (
  store: DeviceCopyStore,
  scope: MemoryLaneScope,
  statuses: readonly PendingWriteStatus[],
): PendingWriteRecord[] =>
  paintingWrites(store.listPendingWrites({ userId: scope.userId }), {
    orgId: scope.orgId,
    targetKind: 'task',
    statuses,
  })

/**
 * Virtual occurrences are never rows on the copy: each read computes them from the Series heads,
 * which show only Pending writes, then paints each card with the writes aimed at its id. The
 * server's accepted writes on a card come first, then the outbox's.
 */
const virtualRecords = (
  store: DeviceCopyStore,
  scope: MemoryLaneScope,
  copy: DeviceCopySnapshot,
  tasks: DeviceCopyRecord[],
  nowMs: number,
): DeviceCopyRecord[] => {
  if (scope.surface.dataSource !== 'listForCurrentUser') return []
  const cards = expandSeriesSlotCards({
    heads: payloadsOf(paintRecords(copy.seriesHeads, taskWrites(store, scope, ['pending']))),
    members: payloadsOf([...tasks, ...copy.materializedOccurrences]),
    nowMs,
  })
  return paintRecords(
    map(cards, (card) => ({ id: rowId(card), payload: JSON.stringify(card) })),
    [
      ...store.listSettledCardWrites({ userId: scope.userId, orgId: scope.orgId }),
      ...taskWrites(store, scope, ['pending', 'refused']),
    ],
  )
}

const readLens = (store: DeviceCopyStore, scope: MemoryLaneScope, nowMs: number): MemoryLens => {
  const copy =
    scope.userId === '' || scope.orgId === '' ? null : store.getDeviceCopy({ userId: scope.userId, orgId: scope.orgId })
  // Pending writes stay quiet on the row; a Refused one keeps its change beside a didn't-save mark.
  const persisted = copy
    ? paintRecords(
        recordsForDataSource(copy.tasks, scope.surface.dataSource),
        taskWrites(store, scope, ['pending', 'refused']),
      )
    : []
  return {
    status: copy ? 'ready' : 'absent',
    loadedAt: copy ? copy.loadedAt : null,
    tasks: copy
      ? filter(
          parseTasks(uniqBy([...virtualRecords(store, scope, copy, persisted, nowMs), ...persisted], 'id')),
          (task) => matchesQuery(task, scope.surface.query),
        )
      : [],
    lists: copy ? compact(map(copy.lists, (record) => listView(record, scope.orgId))) : [],
    tags: copy ? compact(map(copy.tags, tagView)) : [],
    subscribe: (onChange) => {
      if (scope.userId === '' || scope.orgId === '') return noopUnsubscribe
      return store.subscribeCopy({ userId: scope.userId, orgId: scope.orgId }, onChange)
    },
  }
}

const unacceptedCreateIds = (writes: PendingWriteRecord[], orgId: string, kind: DeviceCopyEntityKind): Set<string> =>
  new Set(
    map(
      filter(
        writes,
        (write) => write.orgId === orgId && write.targetKind === kind && write.action === PENDING_CREATE_ACTION,
      ),
      (write) => write.targetId,
    ),
  )

const withPreservedCreates = (
  kind: DeviceCopyEntityKind,
  incoming: DeviceCopyRecord[],
  existing: DeviceCopyRecord[],
  createIds: Set<string>,
): DeviceCopyRecord[] => {
  const incomingIds = new Set(map(incoming, (record) => record.id))
  const kept = filter(existing, (record) => !incomingIds.has(record.id) && createIds.has(record.id))
  return recordsById([...incoming, ...kept])
}

const mergeHydrate = (store: DeviceCopyStore, snapshot: DeviceCopySnapshot): DeviceCopySnapshot => {
  const current = store.getDeviceCopy({ userId: snapshot.userId, orgId: snapshot.orgId })
  const writes = store.listPendingWrites({ userId: snapshot.userId })
  return {
    userId: snapshot.userId,
    orgId: snapshot.orgId,
    loadedAt: snapshot.loadedAt,
    tasks: withPreservedCreates(
      'task',
      snapshot.tasks,
      current?.tasks ?? [],
      unacceptedCreateIds(writes, snapshot.orgId, 'task'),
    ),
    lists: withPreservedCreates(
      'list',
      snapshot.lists,
      current?.lists ?? [],
      unacceptedCreateIds(writes, snapshot.orgId, 'list'),
    ),
    tags: withPreservedCreates(
      'tag',
      snapshot.tags,
      current?.tags ?? [],
      unacceptedCreateIds(writes, snapshot.orgId, 'tag'),
    ),
    seriesHeads: recordsById(snapshot.seriesHeads),
    materializedOccurrences: recordsById(snapshot.materializedOccurrences),
  }
}

const stampedPayload = (id: string, payload: unknown): string => {
  if (typeof payload === 'object' && payload !== null && !isArray(payload)) {
    return JSON.stringify(assign({}, payload, { id, _id: id }))
  }
  return JSON.stringify({ id, _id: id })
}

const rowId = (row: unknown): string => trim(String(get(row, '_id') || get(row, 'id') || ''))

const recordFromRow = (row: unknown): DeviceCopyRecord | null => {
  if (typeof row !== 'object' || row === null || isArray(row)) return null
  const id = rowId(row)
  if (id === '') return null
  return { id, payload: JSON.stringify(row) }
}

const recordsFromRows = (rows: unknown[]): DeviceCopyRecord[] =>
  recordsById(uniqBy(compact(map(rows, recordFromRow)), 'id'))

/** Virtual occurrence cards use `rootId::slot` ids; Device copy does not store them as rows. */
const isVirtualRow = (row: unknown): boolean => get(parseOccurrenceIdentity(rowId(row)), 'kind') === 'virtual'

/**
 * Series root: has an rrule and is the root of its series (no rootTaskId, or rootTaskId === id).
 * Live list often replaces Karine roots with Virtual cards — those are recovered separately.
 */
const isSeriesRootRow = (row: unknown): boolean => {
  const rrule = get(row, ['recurrence', 'rrule'])
  if (typeof rrule !== 'string' || trim(rrule) === '') return false
  const id = rowId(row)
  if (id === '') return false
  const rootId = get(row, ['recurrence', 'rootTaskId'])
  return rootId === undefined || rootId === null || String(rootId) === id
}

/**
 * Materialized occurrence: a persisted series member (rootTaskId set and not this id).
 * Active planning lists often drop these when Virtual cards replace the series; completed /
 * archived surfaces still return them. Leave empty when live sends none — do not invent slots.
 */
const isMaterializedOccurrenceRow = (row: unknown): boolean => {
  const rootId = get(row, ['recurrence', 'rootTaskId'])
  if (typeof rootId !== 'string' || trim(rootId) === '') return false
  const id = rowId(row)
  return id !== '' && id !== rootId
}

/**
 * Recover a Series head from a Virtual card when the live list hid the root.
 * Risk: dueTime / originalOccurrenceDueTime on the card are the Virtual slot, not the template
 * head's dueTime — habit history that needs the true head dueTime may be wrong until a load
 * that returns the persisted root. Virtuals computed from this head stay on the rule, since any
 * slot anchors the same repeats; a rule with COUNT would not, and no Task uses one.
 */
const seriesHeadRowFromVirtual = (row: unknown): unknown | null => {
  if (typeof row !== 'object' || row === null || isArray(row)) return null
  const identity = parseOccurrenceIdentity(rowId(row))
  if (get(identity, 'kind') !== 'virtual') return null
  const rootId = trim(String(get(identity, 'seriesRootId') ?? ''))
  if (rootId === '') return null
  return assign({}, row, { _id: rootId, id: rootId })
}

const coveredByQuery = (record: DeviceCopyRecord, query: TaskListQueryArgs | 'skip'): boolean => {
  if (query === 'skip') return false
  let payload: unknown
  try {
    payload = JSON.parse(record.payload)
  } catch {
    return false
  }
  // Shared Inbox lives in its own lane; listForCurrentUser hydrates must not wipe it.
  if (copyLaneOf(payload) === SHARED_INBOX_LANE) return false
  const teamId = String(get(payload, 'teamId') ?? '')
  const status = get(payload, 'status')
  const tagIds = get(payload, 'tagIds')
  if (isArray(query.teamIds) && query.teamIds.length > 0 && !includes(query.teamIds, teamId)) return false
  if (query.status && status !== query.status) return false
  if (isArray(query.tagIds) && query.tagIds.length > 0) {
    const ids = isArray(tagIds) ? tagIds : []
    if (!some(query.tagIds, (tagId) => includes(ids, tagId))) return false
  }
  return true
}

/**
 * A root row settled at a peel is one member ending, not the Series: it yields to this load's
 * cards, and to a held head this load does not cover (ADR-0017).
 */
const seriesHeadRoots = (
  roots: readonly unknown[],
  cardRootIds: Set<string>,
  current: DeviceCopyRecord[],
  query: TaskListQueryArgs | 'skip',
): unknown[] => {
  const held = keyBy(current, 'id')
  return filter(roots, (row) => {
    if (get(row, 'status') === 'active') return true
    const id = rowId(row)
    if (cardRootIds.has(id)) return false
    const heldHead = get(held, [id])
    return !heldHead || coveredByQuery(heldHead, query)
  })
}

const stampCopyLane = (record: DeviceCopyRecord, lane: DeviceCopyLane): DeviceCopyRecord => {
  let body: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse(record.payload)
    if (isPlainObject(parsed)) body = assign({}, parsed)
  } catch {
    body = {}
  }
  return {
    id: record.id,
    payload: JSON.stringify(assign({}, body, { id: record.id, _id: record.id, copyLane: lane })),
  }
}

/**
 * Replace the Shared Inbox lane from live rows; keep ordinary Device-copy tasks.
 */
const mergeSharedInboxLane = (live: DeviceCopyRecord[], current: DeviceCopyRecord[]): DeviceCopyRecord[] => {
  const stamped = map(live, (record) => stampCopyLane(record, SHARED_INBOX_LANE))
  const stampedIds = new Set(map(stamped, (record) => record.id))
  const ordinary = filter(
    current,
    (record) => copyLaneOfRecord(record) !== SHARED_INBOX_LANE && !stampedIds.has(record.id),
  )
  return recordsById([...ordinary, ...stamped])
}

const mergeScopedRecords = (
  live: DeviceCopyRecord[],
  current: DeviceCopyRecord[],
  query: TaskListQueryArgs | 'skip',
): DeviceCopyRecord[] => {
  const liveIds = new Set(map(live, (record) => record.id))
  const kept = filter(current, (record) => !liveIds.has(record.id) && !coveredByQuery(record, query))
  return recordsById([...live, ...kept])
}

const teamIdsOnLists = (lists: DeviceCopyRecord[]): Set<string> => new Set(map(lists, (record) => record.id))

/**
 * Live rows for one list query, plus tasks on other lists already on the copy.
 * Create-id rows that this query covers are left for hydrate to preserve.
 * Series heads and Materialized occurrences are partitioned from the same live load;
 * Virtual occurrences are dropped (not stored as Device copy rows).
 */
export const buildHydrateSnapshot = (args: {
  userId: string
  orgId: string
  loadedAt: number
  current: DeviceCopySnapshot | null
  query: TaskListQueryArgs | 'skip'
  tasks: readonly unknown[]
  lists?: readonly unknown[]
  tags?: readonly unknown[]
  /** Persist Shared Inbox rows in a lane listForCurrentUser hydrates do not cover. */
  copyLane?: DeviceCopyLane
}): DeviceCopySnapshot => {
  const liveRows = filter([...args.tasks], (row) => typeof row === 'object' && row !== null && !isArray(row))
  const persistedLive = filter(liveRows, (row) => !isVirtualRow(row))
  const virtualLive = filter(liveRows, isVirtualRow)

  const liveTasks = recordsFromRows(persistedLive)

  if (args.copyLane === SHARED_INBOX_LANE) {
    return {
      userId: args.userId,
      orgId: args.orgId,
      loadedAt: args.loadedAt,
      tasks: mergeSharedInboxLane(liveTasks, args.current?.tasks ?? []),
      lists: args.current?.lists ?? [],
      tags: args.current?.tags ?? [],
      seriesHeads: args.current?.seriesHeads ?? [],
      materializedOccurrences: args.current?.materializedOccurrences ?? [],
    }
  }

  const liveMaterialized = filter(persistedLive, isMaterializedOccurrenceRow)
  const headsFromVirtuals = compact(map(virtualLive, seriesHeadRowFromVirtual))
  const liveSeriesRoots = seriesHeadRoots(
    filter(persistedLive, isSeriesRootRow),
    new Set(map(headsFromVirtuals, rowId)),
    args.current?.seriesHeads ?? [],
    args.query,
  )
  const liveSeriesHeadIds = new Set(map(liveSeriesRoots, rowId))
  const recoveredHeads = filter(headsFromVirtuals, (row) => !liveSeriesHeadIds.has(rowId(row)))

  const lists =
    args.lists === undefined
      ? (args.current?.lists ?? [])
      : recordsFromRows(filter([...args.lists], (row) => String(get(row, 'orgId') ?? '') === args.orgId))
  const orgTeamIds = teamIdsOnLists(lists)
  const tags =
    args.tags === undefined
      ? (args.current?.tags ?? [])
      : recordsFromRows(filter([...args.tags], (row) => orgTeamIds.has(String(get(row, 'teamId') ?? ''))))
  return {
    userId: args.userId,
    orgId: args.orgId,
    loadedAt: args.loadedAt,
    tasks: mergeScopedRecords(liveTasks, args.current?.tasks ?? [], args.query),
    lists,
    tags,
    seriesHeads: mergeScopedRecords(
      recordsFromRows([...liveSeriesRoots, ...recoveredHeads]),
      args.current?.seriesHeads ?? [],
      args.query,
    ),
    materializedOccurrences: mergeScopedRecords(
      recordsFromRows(liveMaterialized),
      args.current?.materializedOccurrences ?? [],
      args.query,
    ),
  }
}

export const openDeviceMemory = (store: DeviceCopyStore, now: () => number = Date.now): DeviceMemory => {
  const cache = new Map<string, LensCacheEntry>()

  return {
    open: (scope) => {
      const epoch =
        scope.userId === '' || scope.orgId === '' ? 0 : store.getCopyEpoch({ userId: scope.userId, orgId: scope.orgId })
      const key = scopeKey(scope)
      const hit = cache.get(key)
      if (hit && hit.epoch === epoch) return hit.lens
      const lens = readLens(store, scope, now())
      cache.set(key, { epoch, lens })
      return lens
    },

    commit: (op) => {
      if (op.type === 'hydrate') {
        const who = { userId: op.snapshot.userId, orgId: op.snapshot.orgId }
        const merged = mergeHydrate(store, op.snapshot)
        const current = store.getDeviceCopy(who)
        if (current && sameBody(current, merged)) return
        store.replaceDeviceCopy(merged)
        // A load that settles a card's slot ends the card, and the accepted writes that painted it.
        pruneSettledCardWrites(store, who, now())
        return
      }
      if (op.userId === '' || op.orgId === '') return
      if (op.type === 'upsert' && op.id === '') return
      if (op.type === 'upsert') {
        store.upsertDeviceCopyRecord({
          userId: op.userId,
          orgId: op.orgId,
          kind: op.kind,
          loadedAt: op.loadedAt ?? now(),
          record: { id: op.id, payload: stampedPayload(op.id, op.payload) },
        })
        return
      }
      store.remapDeviceCopyRecord({
        userId: op.userId,
        orgId: op.orgId,
        kind: op.kind,
        fromId: op.fromCreateId,
        toId: op.toServerId,
      })
    },
  }
}
