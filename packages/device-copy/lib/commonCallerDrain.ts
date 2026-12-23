import { find, trim } from 'lodash'

import { resolveAcceptedIds } from './acceptedCreates'
import { createDeviceCopyStore, type DeviceCopySql, type DeviceCopyStore } from './deviceCopyStore'
import { foldAccepted } from './foldAccepted'
import type { WriteIntent, WriteResult } from './intents'
import { commitLocally, kindOfWrite } from './kinds'
import { putWrite, type CommitContext, type Row } from './kinds/kind'
import { paintingWrites, paintRow, rowOf } from './paint'
import type { TaskServer } from './pendingWriteCloud'
import { createPendingWriteVacuum } from './pendingWriteVacuum'

export type { TaskServer } from './pendingWriteCloud'

type Who = { userId: string; orgId: string }

export type CommonCallerDrain = {
  /** One intent through its kind's local commit. Returns before any cloud call. */
  commit: (who: Who, intent: WriteIntent) => WriteResult
  hold: (args: { userId: string }) => { release: () => void }
  whenIdle: () => Promise<void>
}

export type CommonCallerDrainDeps = {
  sql: DeviceCopySql
  server: TaskServer
  now?: () => number
  /** Mints a Create id. The phone binds this to a crypto UUID. */
  newCreateId: () => string
  /** Runs a drain pass off the caller stack. Production uses interaction idle. */
  defer?: (work: () => void) => void
  /** Runs work after ms and returns a cancel. Times the retry of a write left waiting. Defaults to setTimeout. */
  after?: (ms: number, work: () => void) => () => void
}

/**
 * The Task row as the list paints it now: the copy row, or just its id when the copy has none,
 * with this User's Pending and Refused writes on it.
 */
const paintedTask = (store: DeviceCopyStore, who: Who, taskId: string): Row => {
  const record = find(store.getDeviceCopy(who)?.tasks ?? [], (row) => row.id === taskId)
  const base = record ? rowOf(record) : { id: taskId, _id: taskId }
  const writes = paintingWrites(store.listPendingWrites({ userId: who.userId }), {
    orgId: who.orgId,
    targetKind: 'task',
    statuses: ['pending', 'refused'],
  })
  return (
    paintRow(
      base,
      writes.filter((write) => write.targetId === taskId),
    ) ?? base
  )
}

export function openCommonCallerDrain(deps: CommonCallerDrainDeps): CommonCallerDrain {
  const store = createDeviceCopyStore(deps.sql)
  const clock = deps.now ?? Date.now
  const server = deps.server

  const vacuum = createPendingWriteVacuum({
    store,
    now: clock,
    defer: deps.defer,
    after: deps.after,
    net: { subscribeOnline: (onChange) => server.subscribeOnline(onChange) },
    attachments: {
      uploadForWrite: (write) => kindOfWrite(write)?.prepare?.(write, server) ?? Promise.resolve(write),
    },
    // A row no kind reads cannot be sent. Refusing it lets the writes behind it drain.
    cloud: { apply: (write) => kindOfWrite(write)?.deliver(server, write) ?? Promise.resolve('refused') },
    idRefsOf: (write) => kindOfWrite(write)?.idRefs ?? [],
    fold: (write) => foldAccepted(store, write, clock()),
  })

  return {
    commit: (who, intent) => {
      const userId = trim(who.userId)
      const orgId = trim(who.orgId)
      const ctx: CommitContext = {
        store,
        userId,
        orgId,
        now: clock(),
        newCreateId: deps.newCreateId,
        paintedTask: (taskId) => paintedTask(store, { userId, orgId }, taskId),
        put: (write) => {
          putWrite(ctx, write)
        },
      }
      const resolved = resolveAcceptedIds(store, { userId, orgId }, ctx.now, intent)
      if (resolved === null) return { ok: true }
      const result = commitLocally(ctx, resolved)
      // A nudge only: the local commit already stands.
      if (result.ok) vacuum.nudge()
      return result
    },
    hold: (args) => vacuum.hold(args),
    whenIdle: () => vacuum.whenIdle(),
  }
}
