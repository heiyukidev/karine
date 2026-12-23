/**
 * Test doubles for the Device copy's ports: a real SQLite in memory and a recording fake server.
 * Node only (better-sqlite3); the phone never imports this entry.
 */
import Database from 'better-sqlite3'
import { assign, filter, find, forEach, get, isUndefined, map, omit, omitBy, sortBy, without } from 'lodash'

import { openDeviceCopy, type Clock, type DeviceCopy, type Ids, type Server, type Sql, type SqlValue } from './index'

export type MemorySql = { sql: Sql; close: () => void }

/** A fresh `:memory:` database behind the synchronous Sql port. */
export const openMemorySql = (): MemorySql => {
  const db = new Database(':memory:')
  const sql: Sql = {
    execSync: (statement) => {
      db.exec(statement)
    },
    runSync: (statement, params: SqlValue[] = []) => ({ changes: db.prepare(statement).run(...params).changes }),
    getAllSync: <T>(statement: string, params: SqlValue[] = []) => db.prepare(statement).all(...params) as T[],
  }
  return { sql, close: () => db.close() }
}

/** Create ids `create_1`, `create_2`, ... so tests can name them before they exist. */
export const countingIds = (prefix = 'create'): Ids => {
  let next = 0
  return {
    newCreateId: () => {
      next += 1
      return `${prefix}_${next}`
    },
  }
}

export type ManualClock = Required<Clock> & { set: (ms: number) => void; advance: (ms: number) => void }

/** Time moves only on `set` / `advance`, which run the `after` work that has come due. */
export const manualClock = (startMs = 1_700_000_000_000): ManualClock => {
  let nowMs = startMs
  let timers: Array<{ at: number; work: () => void }> = []
  const runDue = (): void => {
    const due = sortBy(
      filter(timers, (timer) => timer.at <= nowMs),
      'at',
    )
    timers = filter(timers, (timer) => timer.at > nowMs)
    forEach(due, (timer) => timer.work())
  }
  return {
    now: () => nowMs,
    after: (ms, work) => {
      const timer = { at: nowMs + ms, work }
      timers.push(timer)
      return () => {
        timers = without(timers, timer)
      }
    },
    set: (ms) => {
      nowMs = ms
      runDue()
    },
    advance: (ms) => {
      nowMs += ms
      runDue()
    },
  }
}

// --- Fake server ----------------------------------------------------------------

export type ServerMethod = Exclude<keyof Server, 'subscribeOnline'>
export type ServerCall = { method: ServerMethod; args: unknown }

type Row = Record<string, unknown> & { _id: string }

export type FakeServer = Server & {
  /** Every mutation and upload call, in order, with the args it got. */
  readonly calls: ServerCall[]
  callsTo: (method: ServerMethod) => unknown[]
  setOnline: (online: boolean) => void
  /** The next call to `method` throws, and the Device copy marks that Pending write Refused. */
  refuseNext: (method: ServerMethod, message?: string) => void
  /** The next call to `method` throws `error` as is (an auth message makes the drain wait). */
  throwNext: (method: ServerMethod, error: Error) => void
  /** The next call to `method` is recorded, then stays in flight until `release` runs. */
  holdNext: (method: ServerMethod) => { release: () => void }
  /** Rows the server holds now, in the shape a live query returns. Hydrate with these. */
  tasks: () => Row[]
  lists: () => Row[]
  tags: () => Row[]
  seedTask: (row: Row) => void
  seedList: (row: Row) => void
  seedTag: (row: Row) => void
}

export type FakeServerOptions = {
  online?: boolean
  /** Owner stamped on tasks the fake creates. */
  userId?: string
  clock?: Clock
}

const defined = <T extends object>(value: T): Partial<T> => omitBy(value, isUndefined) as Partial<T>

export const openFakeServer = (options: FakeServerOptions = {}): FakeServer => {
  let online = options.online ?? false
  const clock = options.clock ?? { now: () => Date.now() }
  const onlineListeners = new Set<(online: boolean) => void>()
  const calls: ServerCall[] = []
  const queued = new Map<ServerMethod, Error[]>()
  const gates = new Map<ServerMethod, Array<Promise<void>>>()
  const tasks = new Map<string, Row>()
  const lists = new Map<string, Row>()
  const tags = new Map<string, Row>()
  const createdIds = new Map<string, string>()
  let serial = 0

  const nextId = (kind: string): string => {
    serial += 1
    return `server_${kind}_${serial}`
  }

  /** Records the call, then throws a queued error or runs the handler. */
  const call = async <R>(method: ServerMethod, args: unknown, handle: () => R): Promise<R> => {
    calls.push({ method, args })
    const gate = gates.get(method)?.shift()
    if (gate) await gate
    const pending = queued.get(method)
    const error = pending?.shift()
    if (error) throw error
    return handle()
  }

  const createOnce = (createId: string, kind: string, build: (id: string) => Row): string => {
    const known = createdIds.get(createId)
    if (known) return known
    const id = nextId(kind)
    createdIds.set(createId, id)
    const row = build(id)
    if (kind === 'task') tasks.set(id, row)
    if (kind === 'list') lists.set(id, row)
    if (kind === 'tag') tags.set(id, row)
    return id
  }

  const patchRow = (rows: Map<string, Row>, id: string, patch: object): void => {
    const row = rows.get(id)
    if (!row) throw new Error(`Task not found: ${id}`)
    rows.set(id, assign({}, row, defined(patch)))
  }

  const setStatus = (taskId: string, status: string): void => patchRow(tasks, taskId, { status })

  /** Like the server: a slot on a running Series settles only that slot, so its card leaves the head. */
  const settleSlot = (args: { taskId: string; occurrenceDueTime?: number }, status: string): void => {
    const recurrence = get(tasks.get(args.taskId), 'recurrence') as Record<string, unknown> | undefined
    const slot = args.occurrenceDueTime
    if (typeof slot !== 'number' || !recurrence?.rrule || recurrence.isActive === false) {
      setStatus(args.taskId, status)
      return
    }
    const exceptions = (recurrence.exceptionOccurrences ?? []) as number[]
    const exceptionOccurrences =
      status === 'active' ? without(exceptions, slot) : sortBy([...without(exceptions, slot), slot])
    patchRow(tasks, args.taskId, { recurrence: { ...recurrence, exceptionOccurrences } })
  }

  return {
    calls,
    callsTo: (method) => map(filter(calls, { method }), 'args'),
    setOnline: (next) => {
      online = next
      for (const listener of onlineListeners) listener(online)
    },
    refuseNext: (method, message = 'Refused by the fake server') => {
      queued.set(method, [...(queued.get(method) ?? []), new Error(message)])
    },
    throwNext: (method, error) => {
      queued.set(method, [...(queued.get(method) ?? []), error])
    },
    holdNext: (method) => {
      let release: () => void = () => {}
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      gates.set(method, [...(gates.get(method) ?? []), gate])
      return { release }
    },
    tasks: () => [...tasks.values()],
    lists: () => [...lists.values()],
    tags: () => [...tags.values()],
    seedTask: (row) => tasks.set(row._id, row),
    seedList: (row) => lists.set(row._id, row),
    seedTag: (row) => tags.set(row._id, row),

    subscribeOnline: (onChange) => {
      onlineListeners.add(onChange)
      onChange(online)
      return () => {
        onlineListeners.delete(onChange)
      }
    },
    createTask: (args) =>
      call('createTask', args, () => ({
        _id: createOnce(args.createId, 'task', (id) =>
          assign(defined(omit(args, ['createId'])), {
            _id: id,
            id,
            createId: args.createId,
            ownerId: options.userId,
            status: 'active',
            priority: args.priority ?? 'Neutral',
            createdAt: clock.now(),
          }),
        ),
      })),
    updateTask: (args) =>
      call('updateTask', args, () => patchRow(tasks, args.taskId, omit(args, ['taskId', 'updateAllNext']))),
    // Like the server: a cut ends the root the slot before and takes the members from the slot on,
    // a slot on a running Series becomes an exception, any other delete on a Series takes the
    // root and every member, and a plain Task goes alone.
    deleteTask: (args) =>
      call('deleteTask', args, () => {
        const row = tasks.get(args.taskId)
        if (!row) throw new Error('Task not found')
        const recurrence = (row.recurrence ?? undefined) as Record<string, unknown> | undefined
        if (!recurrence?.rrule) {
          tasks.delete(args.taskId)
          return
        }
        const slot = args.occurrenceDueTime
        if (args.deleteAllNext === true && typeof slot === 'number') {
          const rootId = String(recurrence.rootTaskId ?? args.taskId)
          const rootRecurrence = get(tasks.get(rootId), 'recurrence') as Record<string, unknown> | undefined
          if (rootRecurrence) {
            const endAt = Math.min((rootRecurrence.endAt as number | undefined) ?? Infinity, slot - 1)
            patchRow(tasks, rootId, { recurrence: { ...rootRecurrence, endAt } })
          }
          forEach([...tasks.values()], (task) => {
            const memberSlot = task.originalOccurrenceDueTime ?? task.dueTime
            if (get(task, ['recurrence', 'rootTaskId']) === rootId && Number(memberSlot) >= slot) tasks.delete(task._id)
          })
          return
        }
        if (typeof slot === 'number' && recurrence.isActive !== false) {
          const exceptions = (recurrence.exceptionOccurrences ?? []) as number[]
          patchRow(tasks, args.taskId, {
            recurrence: { ...recurrence, exceptionOccurrences: [...exceptions, args.occurrenceDueTime] },
          })
          return
        }
        const rootId = String(recurrence.rootTaskId ?? args.taskId)
        forEach([...tasks.values()], (task) => {
          if (task._id === rootId || get(task, ['recurrence', 'rootTaskId']) === rootId) tasks.delete(task._id)
        })
      }),
    completeTask: (args) => call('completeTask', args, () => settleSlot(args, 'completed')),
    archiveTask: (args) =>
      call('archiveTask', args, () =>
        args.archiveAllNext === true ? setStatus(args.taskId, 'archived') : settleSlot(args, 'archived'),
      ),
    unarchiveTask: (args) => call('unarchiveTask', args, () => setStatus(args.taskId, 'active')),
    uncompleteTask: (args) => call('uncompleteTask', args, () => settleSlot(args, 'active')),
    pauseHabit: (args) => call('pauseHabit', args, () => patchRow(tasks, args.taskId, { habitPaused: true })),
    reenableHabit: (args) => call('reenableHabit', args, () => patchRow(tasks, args.taskId, { habitPaused: false })),
    applyCatchUp: (args) => call('applyCatchUp', args, () => null),
    createList: (args) =>
      call('createList', args, () => ({
        _id: createOnce(args.createId, 'list', (id) =>
          assign(defined({ name: args.name, orgId: args.orgId, pictureUrl: args.pictureUrl }), {
            _id: id,
            createId: args.createId,
            isDeletable: true,
          }),
        ),
      })),
    updateList: (args) => call('updateList', args, () => patchRow(lists, args.teamId, omit(args, ['teamId']))),
    archiveList: (args) => call('archiveList', args, () => patchRow(lists, args.teamId, { isActive: false })),
    unarchiveList: (args) => call('unarchiveList', args, () => patchRow(lists, args.teamId, { isActive: true })),
    deleteList: (args) =>
      call('deleteList', args, () => {
        if (!lists.delete(args.teamId)) throw new Error('Team not found')
      }),
    createTag: (args) =>
      call('createTag', args, () => {
        // Like the server, a new title that matches a usable Tag returns that Tag.
        const sameTitle = find([...tags.values()], (tag) => tag.title === args.title && tag.status === 'active')
        if (sameTitle && !createdIds.has(args.createId)) return sameTitle
        return {
          _id: createOnce(args.createId, 'tag', (id) =>
            assign(defined({ title: args.title, teamId: args.teamId, color: args.color }), {
              _id: id,
              createId: args.createId,
              status: 'active',
            }),
          ),
          createId: args.createId,
        }
      }),
    updateTag: (args) => call('updateTag', args, () => patchRow(tags, args.tagId, omit(args, ['tagId']))),
    deleteTag: (args) =>
      call('deleteTag', args, () => {
        if (!tags.delete(args.tagId)) throw new Error('Tag not found')
      }),
    generateUploadUrl: () => call('generateUploadUrl', undefined, () => `https://upload.test/${nextId('upload')}`),
    putAttachment: (url, init) =>
      call('putAttachment', { url, init }, () => {
        const storageId = nextId('storage')
        return { ok: true, json: async () => ({ storageId }) }
      }),
    registerAttachment: (args) => call('registerAttachment', args, () => null),
  }
}

export type TestDeviceCopy = {
  copy: DeviceCopy
  server: FakeServer
  sql: Sql
  clock: ManualClock
  close: () => void
}

/** A Device copy over a fresh memory database and an offline fake server. */
export const openTestDeviceCopy = (options: { userId?: string; online?: boolean } = {}): TestDeviceCopy => {
  const memorySql = openMemorySql()
  const clock = manualClock()
  const server = openFakeServer({ online: options.online, userId: options.userId ?? 'user_a', clock })
  const copy = openDeviceCopy({ sql: memorySql.sql, server, clock, ids: countingIds() })
  return { copy, server, sql: memorySql.sql, clock, close: memorySql.close }
}
