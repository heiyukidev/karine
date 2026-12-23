/**
 * The Device copy: the phone's copy of each org, the Pending writes that change it, and the
 * drain that sends them (GLOSSARY.md, Offline). Callers write intents and watch queries; the
 * Device copy commits locally at once and sends each Pending write when a held User is online.
 */
import type { ConvexClientTask } from '@karine/task-logic/convex-adapter'
import { occurrenceWriteArgs } from '@karine/types/series'
import { filter, map, sortBy } from 'lodash'

import { acceptedIdResolver } from './lib/acceptedCreates'
import { openCommonCallerDrain, type TaskServer } from './lib/commonCallerDrain'
import {
  resolveDeviceCopyCatalogLists,
  resolveDeviceCopyCatalogTags,
  type DeviceCopyCatalogListRow,
  type DeviceCopyCatalogTagRow,
} from './lib/deviceCopyCatalog'
import {
  createDeviceCopyStore,
  type DeviceCopySql,
  type LastOrg,
  type PendingWriteTargetKind,
} from './lib/deviceCopyStore'
import { buildHydrateSnapshot, openDeviceMemory } from './lib/deviceMemory'
import { resolveOpenedTaskRaw } from './lib/openedTaskDevice'
import { hasDidNotSaveMark } from './lib/refusedWriteSurface'
import type { TaskLane } from './lib/taskListLane'
import {
  commitIntent,
  intentOfWrite,
  type UnrecognizedWrite,
  type WriteIntent,
  type WriteResult,
} from './lib/writeIntent'

export { createDeviceCopyTables } from './lib/deviceCopyStore'
export type { DeviceCopySql, SqlValue } from './lib/deviceCopyStore'
export type { LastOrg, PendingWriteTargetKind } from './lib/deviceCopyStore'
export type { TaskServer } from './lib/commonCallerDrain'
export type { TaskLane, TaskListQueryArgs } from './lib/taskListLane'
export type { UnrecognizedWrite, WriteIntent, WriteRefusalReason, WriteResult } from './lib/writeIntent'
export type {
  CatchUpPendingWriteArgs,
  CreatePendingWriteArgs,
  DeletePendingWriteArgs,
  EditPendingScope,
  EditPendingWriteArgs,
  ListCreatePendingWriteArgs,
  ListEditPendingWriteArgs,
  NamedStatusPendingWriteArgs,
  TagCreatePendingWriteArgs,
  TagEditPendingWriteArgs,
} from './lib/pendingWriteCloud'

// --- Ports ------------------------------------------------------------------

/** Synchronous SQLite. The phone binds expo-sqlite; tests bind better-sqlite3. */
export type Sql = DeviceCopySql
/** One method per Convex mutation, plus online state and attachment upload. */
export type Server = TaskServer
/** `after` runs work once ms have passed and returns a cancel. Defaults to setTimeout. */
export type Clock = { now: () => number; after?: (ms: number, work: () => void) => () => void }
/** Mints Create ids. The phone binds a crypto UUID. */
export type Ids = { newCreateId: () => string }
/** Runs a drain pass off the caller's stack. Defaults to a microtask. */
export type Defer = (work: () => void) => void

export type DeviceCopyPorts = {
  sql: Sql
  server: Server
  ids: Ids
  /** Defaults to the system clock. */
  clock?: Clock
  defer?: Defer
}

// --- Watches ------------------------------------------------------------------

/** `get` returns the same value until the Device copy changes, so it suits useSyncExternalStore. */
export type Watch<T> = {
  subscribe: (onChange: () => void) => () => void
  get: () => T
}

export type TaskLaneView = {
  /** `absent` until this User has a Device copy of this org. */
  status: 'absent' | 'ready'
  loadedAt: number | null
  tasks: ConvexClientTask[]
}
export type ListRow = DeviceCopyCatalogListRow
export type TagRow = DeviceCopyCatalogTagRow
export type TaskRow = Record<string, unknown>

export type WatchQuery =
  | { type: 'tasks'; lane: TaskLane }
  | {
      type: 'lists'
      /** The server's Lists: undefined while loading, when the copy's Lists stand in. Unsent Create ids are added. */
      live?: readonly ListRow[]
    }
  | {
      type: 'tags'
      /** The server's Tags: undefined while loading, when the copy's Tags stand in. Unsent Create ids are added. */
      live?: readonly TagRow[]
    }
  | {
      type: 'task'
      /** The opened id. A Virtual id opens its Series head once the root row has settled. */
      taskId: string
      /** The server's row for the base Task: undefined while loading, null when it has none. Preferred over the copy. */
      live?: unknown
    }
  | { type: 'didNotSave'; targetId: string }

export type WatchValue<Q extends WatchQuery> = Q extends { type: 'tasks' }
  ? TaskLaneView
  : Q extends { type: 'lists' }
    ? ListRow[]
    : Q extends { type: 'tags' }
      ? TagRow[]
      : Q extends { type: 'task' }
        ? TaskRow | null
        : boolean

// --- Refusals -----------------------------------------------------------------

/** A Refused write: the server answered no. Its didn't-save mark stays until the target changes. */
export type RefusalEvent = {
  writeId: string
  targetKind: PendingWriteTargetKind
  targetId: string
  intent: WriteIntent | UnrecognizedWrite
  createdAt: number
}

export type RefusalFeed = {
  subscribe: (onChange: () => void) => () => void
  /** Refused writes in this feed's reach that no surface has claimed yet, oldest first. */
  list: () => RefusalEvent[]
  /** A surface that showed this refusal claims it, so it leaves the feed. The mark stays. */
  claim: (writeId: string) => void
}

// --- The Device copy ----------------------------------------------------------

export type HydrateArgs = {
  lane: TaskLane
  loadedAt: number
  /**
   * The server's whole answer for the lane's query: covered rows it leaves out are dropped.
   * Unaccepted Create ids on the copy are kept. Never pass an answer to a signed-out caller.
   */
  tasks: readonly unknown[]
  /** Omit while the live List load is pending, to keep the copy's Lists. */
  lists?: readonly unknown[]
  tags?: readonly unknown[]
}

/** One User in one org. */
export type ScopedDeviceCopy = {
  /** Commits locally before it returns, then leaves a Pending write for the drain. */
  write: (intent: WriteIntent) => WriteResult
  watch: <Q extends WatchQuery>(query: Q) => Watch<WatchValue<Q>>
  /** Lays a live load over the Device copy without losing what Pending writes painted. */
  hydrate: (args: HydrateArgs) => void
  refusals: RefusalFeed
}

export type DeviceSession = {
  lastOrg: (userId: string) => LastOrg | null
  /** The org to open with no session. Null after sign-out until a User opens an org. */
  lastUser: () => LastOrg | null
  rememberOrg: (args: { userId: string; orgId: string; inboxTeamId: string }) => void
  /** Ends no-session open. The Device copy and Pending writes stay for the next sign-in. */
  signOut: () => void
}

export type DeviceCopy = {
  scope: (who: { userId: string; orgId: string }) => ScopedDeviceCopy
  /** This User's refusals in every org, for the app-wide Alert. Claims are shared with each scope's feed. */
  refusals: (userId: string) => RefusalFeed
  /** The session is live: drain this User's Pending writes while online. Release on sign-out. */
  hold: (userId: string) => { release: () => void }
  /** Resolves when the drain pass in flight finishes. Does not start one. */
  whenIdle: () => Promise<void>
  session: DeviceSession
}

const byEpoch = <T>(epoch: () => number, read: () => T): (() => T) => {
  let cached: { epoch: number; value: T } | null = null
  return () => {
    const now = epoch()
    if (cached && cached.epoch === now) return cached.value
    cached = { epoch: now, value: read() }
    return cached.value
  }
}

export function openDeviceCopy(ports: DeviceCopyPorts): DeviceCopy {
  const clock = ports.clock ?? { now: () => Date.now() }
  const store = createDeviceCopyStore(ports.sql)
  const memory = openDeviceMemory(store, () => clock.now())
  const drain = openCommonCallerDrain({
    sql: ports.sql,
    server: ports.server,
    now: () => clock.now(),
    newCreateId: () => ports.ids.newCreateId(),
    defer: ports.defer,
    ...(ports.clock?.after ? { after: ports.clock.after } : {}),
  })
  const claimed = new Set<string>()
  const claimListeners = new Set<() => void>()
  let claimVersion = 0

  /** Refused writes of this User not yet claimed: in one org, or with no org, in all of them. */
  const refusalFeed = (userId: string, orgId?: string): RefusalFeed => ({
    subscribe: (onChange) => {
      claimListeners.add(onChange)
      const unsubscribe = store.subscribeOutbox({ userId }, onChange)
      return () => {
        claimListeners.delete(onChange)
        unsubscribe()
      }
    },
    list: byEpoch(
      () => store.getOutboxEpoch({ userId }) * 1_000_003 + claimVersion,
      () =>
        map(
          sortBy(
            filter(
              store.listPendingWrites({ userId }),
              (write) =>
                (orgId === undefined || write.orgId === orgId) && write.status === 'refused' && !claimed.has(write.id),
            ),
            'createdAt',
          ),
          (write) => ({
            writeId: write.id,
            targetKind: write.targetKind,
            targetId: write.targetId,
            intent: intentOfWrite(write),
            createdAt: write.createdAt,
          }),
        ),
    ),
    claim: (writeId) => {
      if (claimed.has(writeId)) return
      claimed.add(writeId)
      claimVersion += 1
      for (const listener of claimListeners) listener()
    },
  })

  const scope = ({ userId, orgId }: { userId: string; orgId: string }): ScopedDeviceCopy => {
    const who = { userId, orgId }
    const copyEpoch = (): number => store.getCopyEpoch(who)
    const subscribeCopy = (onChange: () => void): (() => void) => store.subscribeCopy(who, onChange)
    const writes = () => store.listPendingWrites({ userId })
    const copy = () => store.getDeviceCopy(who)

    const watchOf = <T>(read: () => T): Watch<T> => ({ subscribe: subscribeCopy, get: byEpoch(copyEpoch, read) })

    const watch = (query: WatchQuery): Watch<unknown> => {
      switch (query.type) {
        case 'tasks':
          return watchOf<TaskLaneView>(() => {
            const lens = memory.open({ userId, orgId, surface: query.lane })
            return { status: lens.status, loadedAt: lens.loadedAt, tasks: lens.tasks }
          })
        case 'lists':
          return watchOf(() =>
            resolveDeviceCopyCatalogLists({
              live: query.live,
              lists: copy()?.lists ?? [],
              pendingWrites: writes(),
              orgId,
            }),
          )
        case 'tags':
          return watchOf(() =>
            resolveDeviceCopyCatalogTags({
              live: query.live,
              tags: copy()?.tags ?? [],
              pendingWrites: writes(),
              orgId,
            }),
          )
        case 'task':
          return watchOf(() => {
            // A Create id opened before its create was accepted shows the server row it became.
            const openedTaskId = acceptedIdResolver(store, who, clock.now())(query.taskId).id
            return resolveOpenedTaskRaw({
              live: query.live ?? null,
              store,
              userId,
              orgId,
              taskId: occurrenceWriteArgs(openedTaskId).baseTaskId,
              openedTaskId,
            }).raw as TaskRow | null
          })
        case 'didNotSave':
          return watchOf(() =>
            hasDidNotSaveMark(writes(), acceptedIdResolver(store, who, clock.now())(query.targetId).id, orgId),
          )
      }
    }

    return {
      write: (intent) => commitIntent(drain, who, intent),
      watch: watch as ScopedDeviceCopy['watch'],
      hydrate: (args) => {
        memory.commit({
          type: 'hydrate',
          snapshot: buildHydrateSnapshot({
            userId,
            orgId,
            loadedAt: args.loadedAt,
            current: copy(),
            query: args.lane.query,
            tasks: args.tasks,
            lists: args.lists,
            tags: args.tags,
            ...(args.lane.dataSource === 'sharedInbox' ? { copyLane: 'sharedInbox' as const } : {}),
          }),
        })
      },
      refusals: refusalFeed(userId, orgId),
    }
  }

  return {
    scope,
    refusals: (userId) => refusalFeed(userId),
    hold: (userId) => drain.hold({ userId }),
    whenIdle: () => drain.whenIdle(),
    session: {
      lastOrg: (userId) => store.getLastOrg({ userId }),
      lastUser: () => store.getLastOpened(),
      rememberOrg: (args) => store.rememberLastOrg({ ...args, openedAt: clock.now() }),
      signOut: () => store.markSignedOut({ signedOutAt: clock.now() }),
    },
  }
}
