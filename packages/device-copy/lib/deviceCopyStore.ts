import { assign, compact, filter, forEach, head, includes, isPlainObject, map, uniq } from 'lodash'

import { retargetIn, type IdRefs } from './idRefs'

export type SqlValue = string | number | null

export type DeviceCopySql = {
  execSync: (sql: string) => void
  runSync: (sql: string, params?: SqlValue[]) => { changes: number }
  getAllSync: <T>(sql: string, params?: SqlValue[]) => T[]
}

export type DeviceCopyRecord = {
  id: string
  payload: string
}

export type DeviceCopySnapshot = {
  userId: string
  orgId: string
  loadedAt: number
  tasks: DeviceCopyRecord[]
  lists: DeviceCopyRecord[]
  tags: DeviceCopyRecord[]
  seriesHeads: DeviceCopyRecord[]
  materializedOccurrences: DeviceCopyRecord[]
}

export type PendingWriteStatus = 'pending' | 'refused'

export type PendingWriteTargetKind = 'task' | 'list' | 'tag'

export type PendingWriteRecord = {
  id: string
  userId: string
  orgId: string
  targetKind: PendingWriteTargetKind
  targetId: string
  action: string
  payload: string
  createdAt: number
  status: PendingWriteStatus
  /**
   * Bumped on every payload replace. Vacuum snapshots this at apply time and
   * only deletes the row on accept when it still matches — so a mid-flight
   * coalesce keeps the newer payload as a pending write (no third status).
   */
  payloadVersion: number
}

export type LastOrg = {
  userId: string
  orgId: string
  inboxTeamId: string | null
  openedAt: number
  copyLoaded: boolean
}

export type DeviceCopyTaskUpsert = {
  userId: string
  orgId: string
  record: DeviceCopyRecord
  loadedAt: number
}

/** Pending-write action for a Task, List, or Tag that the server has not accepted. */
export const PENDING_CREATE_ACTION = 'create'

/** Hard delete of a Create id. Before accept, the drain drops that id and every write aimed at it. */
export const PENDING_DELETE_ACTION = 'delete'

export type DeviceCopyEntityKind = 'task' | 'list' | 'tag'

/** A table one record can be written to or dropped from: an entity, or a Series head. */
export type DeviceCopyRecordKind = DeviceCopyEntityKind | 'seriesHead'

export type DeviceCopyRecordUpsert = {
  userId: string
  orgId: string
  kind: DeviceCopyRecordKind
  record: DeviceCopyRecord
  loadedAt: number
}

export type DeviceCopyRecordRemap = {
  userId: string
  orgId: string
  kind: DeviceCopyEntityKind
  fromId: string
  toId: string
}

/** What a Create id became when its create was accepted. */
export type AcceptedCreate = {
  serverId: string
  targetKind: PendingWriteTargetKind
  /** A Tag title-match accept (ADR-0011): writes aimed at the Create id drop, references still follow. */
  dropsWrites: boolean
}

/**
 * How long an accepted Create id still resolves. A screen, draft, or reminder may hold it after
 * accept; a month outlives any of them, and expired rows go on the next accept.
 */
export const ACCEPTED_CREATE_KEPT_MS = 30 * 24 * 60 * 60 * 1000

export type DeviceCopyStore = {
  replaceDeviceCopy: (snapshot: DeviceCopySnapshot) => void
  upsertDeviceCopyTask: (args: DeviceCopyTaskUpsert) => void
  upsertDeviceCopyRecord: (args: DeviceCopyRecordUpsert) => void
  remapDeviceCopyRecord: (args: DeviceCopyRecordRemap) => void
  getDeviceCopy: (args: { userId: string; orgId: string }) => DeviceCopySnapshot | null
  getCopyEpoch: (args: { userId: string; orgId: string }) => number
  subscribeCopy: (args: { userId: string; orgId: string }, onChange: () => void) => () => void
  /** Bumps on every Pending-write change for that User, in any org. Copy epochs of the touched orgs bump too. */
  getOutboxEpoch: (args: { userId: string }) => number
  subscribeOutbox: (args: { userId: string }, onChange: () => void) => () => void
  rememberLastOrg: (args: { userId: string; orgId: string; inboxTeamId: string; openedAt: number }) => void
  getLastOrg: (args: { userId: string }) => LastOrg | null
  /** The org to open with no session. Null after `markSignedOut`, until that User opens an org again. */
  getLastOpened: () => LastOrg | null
  /** Ends no-session open on this phone. Pending writes and the Device copy stay for the next sign-in. */
  markSignedOut: (args: { signedOutAt: number }) => void
  enqueuePendingWrite: (write: Omit<PendingWriteRecord, 'payloadVersion'> & { payloadVersion?: number }) => void
  listPendingWrites: (args: { userId: string }) => PendingWriteRecord[]
  /** Deletes only when `payloadVersion` still matches the row (sent version). */
  markPendingWriteAccepted: (args: { userId: string; writeId: string; payloadVersion: number }) => void
  /** True only on the `pending → refused` transition. */
  markPendingWriteRefused: (args: { userId: string; writeId: string }) => boolean
  dropPendingWritesForTarget: (args: { userId: string; targetId: string }) => void
  /** Deletes one Pending or Refused write by id for that User. */
  dropPendingWrite: (args: { userId: string; writeId: string }) => void
  replacePendingWritePayload: (args: { userId: string; writeId: string; payload: string }) => void
  dropDeviceCopyRecord: (args: { userId: string; orgId: string; kind: DeviceCopyRecordKind; id: string }) => void
  /**
   * Keeps a write the server accepted on a Virtual card. The card is computed from its head on
   * each read and is never a row, so the write itself stays to paint it. Writing the same write
   * id again replaces it.
   */
  settleCardWrite: (write: PendingWriteRecord) => void
  /** The settled card writes of one org, oldest first. */
  listSettledCardWrites: (args: { userId: string; orgId: string }) => PendingWriteRecord[]
  dropSettledCardWrites: (args: { userId: string; orgId: string; writeIds: readonly string[] }) => void
  /**
   * After a create accept: remap the device-copy row, retarget follower pending
   * writes to the server id (or drop them when `dropFollowers`), and delete the
   * create outbox row when `payloadVersion` still matches. The create row itself
   * keeps its phone Create id until that delete — never rewrite its payload
   * `createId`. For list/tag accepts, also rewrite teamId / tagIds references
   * across that org’s device-copy task rows and other pending payloads.
   * Tag title-match accept sets `dropFollowers` (ADR-0011): followers are
   * deleted, not refused, and not retargeted onto the existing Tag.
   * `idRefsOf` names where a stored write may hold the Create id; only those paths change.
   * The Create id is kept as an accepted create, so a write made at it later lands on the server id.
   */
  remapAcceptedCreate: (args: {
    userId: string
    orgId: string
    createId: string
    serverId: string
    targetKind: PendingWriteTargetKind
    writeId: string
    payloadVersion: number
    dropFollowers?: boolean
    idRefsOf: (write: { targetKind: PendingWriteTargetKind; action: string }) => IdRefs
    acceptedAt: number
  }) => void
  /** What this Create id became, while it is kept (`ACCEPTED_CREATE_KEPT_MS`). */
  getAcceptedCreate: (args: { userId: string; orgId: string; createId: string; now: number }) => AcceptedCreate | null
}

type EntityTable =
  | 'device_copy_tasks'
  | 'device_copy_lists'
  | 'device_copy_tags'
  | 'device_copy_series_heads'
  | 'device_copy_materialized_occurrences'

const ENTITY_TABLES: EntityTable[] = [
  'device_copy_tasks',
  'device_copy_lists',
  'device_copy_tags',
  'device_copy_series_heads',
  'device_copy_materialized_occurrences',
]

const TABLE_BY_KIND: Record<DeviceCopyRecordKind, EntityTable> = {
  task: 'device_copy_tasks',
  list: 'device_copy_lists',
  tag: 'device_copy_tags',
  seriesHead: 'device_copy_series_heads',
}

const scopeKey = (userId: string, orgId: string): string => `${userId}\0${orgId}`

/** Where a copy Task row names a List or Tag, so an accepted List or Tag create renames it there. */
const TASK_ROW_REFS: IdRefs = ['teamId', 'tagIds[]']

const retargetPayload = (payload: string, toId: string): string => {
  try {
    const parsed: unknown = JSON.parse(payload)
    if (isPlainObject(parsed)) {
      return JSON.stringify(assign({}, parsed, { id: toId, _id: toId }))
    }
  } catch {
    return payload
  }
  return payload
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS device_copy_meta (
  user_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  loaded_at INTEGER NOT NULL,
  opened_at INTEGER,
  copy_loaded INTEGER NOT NULL DEFAULT 0,
  inbox_team_id TEXT,
  signed_out_at INTEGER,
  PRIMARY KEY (user_id, org_id)
);

CREATE TABLE IF NOT EXISTS device_copy_tasks (
  user_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (user_id, org_id, record_id)
);

CREATE TABLE IF NOT EXISTS device_copy_lists (
  user_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (user_id, org_id, record_id)
);

CREATE TABLE IF NOT EXISTS device_copy_tags (
  user_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (user_id, org_id, record_id)
);

CREATE TABLE IF NOT EXISTS device_copy_series_heads (
  user_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (user_id, org_id, record_id)
);

CREATE TABLE IF NOT EXISTS device_copy_materialized_occurrences (
  user_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (user_id, org_id, record_id)
);

CREATE TABLE IF NOT EXISTS pending_writes (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  action TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  payload_version INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS pending_writes_by_user_created
  ON pending_writes (user_id, created_at);

CREATE INDEX IF NOT EXISTS pending_writes_by_user_target
  ON pending_writes (user_id, target_id);

CREATE TABLE IF NOT EXISTS settled_card_writes (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  action TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  payload_version INTEGER NOT NULL,
  PRIMARY KEY (user_id, org_id, id)
);

CREATE TABLE IF NOT EXISTS accepted_creates (
  user_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  create_id TEXT NOT NULL,
  server_id TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  drops_writes INTEGER NOT NULL,
  accepted_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, org_id, create_id)
);
`

const columnNames = (sql: DeviceCopySql, table: string): string[] =>
  map(sql.getAllSync<{ name: string }>(`PRAGMA table_info(${table})`), (row) => row.name)

/**
 * Creates every Device copy table through an async exec, so a caller can do a new database's slow
 * first writes before the store opens and reads synchronously. Safe to run on existing tables.
 */
export const createDeviceCopyTables = (execAsync: (sql: string) => Promise<void>): Promise<void> =>
  execAsync(SCHEMA_SQL)

const migrate = (sql: DeviceCopySql): void => {
  sql.execSync(SCHEMA_SQL)
  const addedCopyLoaded = !includes(columnNames(sql, 'device_copy_meta'), 'copy_loaded')
  if (!includes(columnNames(sql, 'device_copy_meta'), 'opened_at')) {
    sql.execSync('ALTER TABLE device_copy_meta ADD COLUMN opened_at INTEGER')
  }
  if (!includes(columnNames(sql, 'device_copy_meta'), 'inbox_team_id')) {
    sql.execSync('ALTER TABLE device_copy_meta ADD COLUMN inbox_team_id TEXT')
  }
  if (!includes(columnNames(sql, 'device_copy_meta'), 'signed_out_at')) {
    sql.execSync('ALTER TABLE device_copy_meta ADD COLUMN signed_out_at INTEGER')
  }
  if (addedCopyLoaded) {
    sql.execSync('ALTER TABLE device_copy_meta ADD COLUMN copy_loaded INTEGER NOT NULL DEFAULT 0')
    sql.execSync('UPDATE device_copy_meta SET copy_loaded = 1')
  }
  if (!includes(columnNames(sql, 'pending_writes'), 'payload_version')) {
    sql.execSync('ALTER TABLE pending_writes ADD COLUMN payload_version INTEGER NOT NULL DEFAULT 0')
  }
}

const clearEntityTable = (sql: DeviceCopySql, table: EntityTable, userId: string, orgId: string): void => {
  sql.runSync(`DELETE FROM ${table} WHERE user_id = ? AND org_id = ?`, [userId, orgId])
}

const insertRecords = (
  sql: DeviceCopySql,
  table: EntityTable,
  userId: string,
  orgId: string,
  records: DeviceCopyRecord[],
): void => {
  for (const record of records) {
    sql.runSync(`INSERT INTO ${table} (user_id, org_id, record_id, payload) VALUES (?, ?, ?, ?)`, [
      userId,
      orgId,
      record.id,
      record.payload,
    ])
  }
}

const readRecords = (sql: DeviceCopySql, table: EntityTable, userId: string, orgId: string): DeviceCopyRecord[] => {
  const rows = sql.getAllSync<{ record_id: string; payload: string }>(
    `SELECT record_id, payload FROM ${table} WHERE user_id = ? AND org_id = ? ORDER BY record_id ASC`,
    [userId, orgId],
  )
  return map(rows, (row) => ({ id: row.record_id, payload: row.payload }))
}

/** The outbox and the settled card writes keep a write in the same columns. */
const WRITE_COLUMNS =
  'id, user_id, org_id, target_kind, target_id, action, payload, created_at, status, payload_version'

type WriteRow = {
  id: string
  user_id: string
  org_id: string
  target_kind: PendingWriteTargetKind
  target_id: string
  action: string
  payload: string
  created_at: number
  status: PendingWriteStatus
  payload_version: number
}

const writeOfRow = (row: WriteRow): PendingWriteRecord => ({
  id: row.id,
  userId: row.user_id,
  orgId: row.org_id,
  targetKind: row.target_kind,
  targetId: row.target_id,
  action: row.action,
  payload: row.payload,
  createdAt: row.created_at,
  status: row.status,
  payloadVersion: row.payload_version,
})

const storesBySql = new WeakMap<DeviceCopySql, DeviceCopyStore>()

type LastOrgRow = {
  user_id: string
  org_id: string
  inbox_team_id: string | null
  opened_at: number | null
  loaded_at: number
  copy_loaded: number
}

const lastOrgFromRow = (row: LastOrgRow | undefined): LastOrg | null => {
  if (!row) return null
  const inboxTeamId = row.inbox_team_id && row.inbox_team_id !== '' ? row.inbox_team_id : null
  return {
    userId: row.user_id,
    orgId: row.org_id,
    inboxTeamId,
    openedAt: row.opened_at ?? row.loaded_at,
    copyLoaded: row.copy_loaded === 1,
  }
}

export const createDeviceCopyStore = (sql: DeviceCopySql): DeviceCopyStore => {
  const existing = storesBySql.get(sql)
  if (existing) return existing
  const store = openDeviceCopyStore(sql)
  storesBySql.set(sql, store)
  return store
}

const openDeviceCopyStore = (sql: DeviceCopySql): DeviceCopyStore => {
  migrate(sql)
  const epochs = new Map<string, number>()
  const listeners = new Map<string, Set<() => void>>()

  const outboxEpochs = new Map<string, number>()
  const outboxListeners = new Map<string, Set<() => void>>()

  const bump = (userId: string, orgId: string): void => {
    const key = scopeKey(userId, orgId)
    epochs.set(key, (epochs.get(key) ?? 0) + 1)
    const set = listeners.get(key)
    if (!set) return
    for (const listener of set) {
      listener()
    }
  }

  // Copy views overlay Pending writes, so an outbox change is also a copy change for its orgs.
  const bumpOutbox = (userId: string, orgIds: readonly string[]): void => {
    forEach(uniq(orgIds), (orgId) => {
      bump(userId, orgId)
    })
    outboxEpochs.set(userId, (outboxEpochs.get(userId) ?? 0) + 1)
    const set = outboxListeners.get(userId)
    if (!set) return
    for (const listener of set) {
      listener()
    }
  }

  const outboxOrgIds = (where: string, params: SqlValue[]): string[] =>
    map(
      sql.getAllSync<{ org_id: string }>(`SELECT DISTINCT org_id FROM pending_writes WHERE ${where}`, params),
      (row) => row.org_id,
    )

  const upsertRecord = ({ userId, orgId, kind, record, loadedAt }: DeviceCopyRecordUpsert): void => {
    const table = TABLE_BY_KIND[kind]
    sql.execSync('BEGIN IMMEDIATE')
    try {
      sql.runSync(
        `INSERT INTO ${table} (user_id, org_id, record_id, payload)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, org_id, record_id) DO UPDATE SET payload = excluded.payload`,
        [userId, orgId, record.id, record.payload],
      )
      sql.runSync(
        `INSERT INTO device_copy_meta (user_id, org_id, loaded_at, copy_loaded)
         VALUES (?, ?, ?, 1)
         ON CONFLICT(user_id, org_id) DO UPDATE SET
           copy_loaded = 1,
           loaded_at = CASE
             WHEN device_copy_meta.copy_loaded = 1 THEN device_copy_meta.loaded_at
             ELSE excluded.loaded_at
           END`,
        [userId, orgId, loadedAt],
      )
      sql.execSync('COMMIT')
    } catch (error) {
      sql.execSync('ROLLBACK')
      throw error
    }
    bump(userId, orgId)
  }

  const store: DeviceCopyStore = {
    replaceDeviceCopy: (snapshot) => {
      sql.execSync('BEGIN IMMEDIATE')
      try {
        for (const table of ENTITY_TABLES) {
          clearEntityTable(sql, table, snapshot.userId, snapshot.orgId)
        }
        insertRecords(sql, 'device_copy_tasks', snapshot.userId, snapshot.orgId, snapshot.tasks)
        insertRecords(sql, 'device_copy_lists', snapshot.userId, snapshot.orgId, snapshot.lists)
        insertRecords(sql, 'device_copy_tags', snapshot.userId, snapshot.orgId, snapshot.tags)
        insertRecords(sql, 'device_copy_series_heads', snapshot.userId, snapshot.orgId, snapshot.seriesHeads)
        insertRecords(
          sql,
          'device_copy_materialized_occurrences',
          snapshot.userId,
          snapshot.orgId,
          snapshot.materializedOccurrences,
        )
        sql.runSync(
          `INSERT INTO device_copy_meta (user_id, org_id, loaded_at, opened_at, copy_loaded)
           VALUES (?, ?, ?, ?, 1)
           ON CONFLICT(user_id, org_id) DO UPDATE SET
             loaded_at = excluded.loaded_at,
             opened_at = excluded.opened_at,
             copy_loaded = 1`,
          [snapshot.userId, snapshot.orgId, snapshot.loadedAt, snapshot.loadedAt],
        )
        sql.execSync('COMMIT')
      } catch (error) {
        sql.execSync('ROLLBACK')
        throw error
      }
      bump(snapshot.userId, snapshot.orgId)
    },

    upsertDeviceCopyTask: ({ userId, orgId, record, loadedAt }) => {
      upsertRecord({ userId, orgId, kind: 'task', record, loadedAt })
    },

    upsertDeviceCopyRecord: (args) => {
      upsertRecord(args)
    },

    remapDeviceCopyRecord: ({ userId, orgId, kind, fromId, toId }) => {
      if (fromId === '' || toId === '' || fromId === toId) return
      const table = TABLE_BY_KIND[kind]
      const source = head(
        sql.getAllSync<{ payload: string }>(
          `SELECT payload FROM ${table} WHERE user_id = ? AND org_id = ? AND record_id = ?`,
          [userId, orgId, fromId],
        ),
      )
      if (!source) return
      const destination = head(
        sql.getAllSync<{ record_id: string }>(
          `SELECT record_id FROM ${table} WHERE user_id = ? AND org_id = ? AND record_id = ?`,
          [userId, orgId, toId],
        ),
      )
      sql.execSync('BEGIN IMMEDIATE')
      try {
        if (destination) {
          sql.runSync(`DELETE FROM ${table} WHERE user_id = ? AND org_id = ? AND record_id = ?`, [
            userId,
            orgId,
            fromId,
          ])
        } else {
          sql.runSync(
            `UPDATE ${table} SET record_id = ?, payload = ? WHERE user_id = ? AND org_id = ? AND record_id = ?`,
            [toId, retargetPayload(source.payload, toId), userId, orgId, fromId],
          )
        }
        sql.execSync('COMMIT')
      } catch (error) {
        sql.execSync('ROLLBACK')
        throw error
      }
      bump(userId, orgId)
    },

    getDeviceCopy: ({ userId, orgId }) => {
      const meta = sql.getAllSync<{ loaded_at: number; copy_loaded: number }>(
        `SELECT loaded_at, copy_loaded FROM device_copy_meta WHERE user_id = ? AND org_id = ?`,
        [userId, orgId],
      )
      const first = head(meta)
      if (!first || first.copy_loaded !== 1) {
        return null
      }
      return {
        userId,
        orgId,
        loadedAt: first.loaded_at,
        tasks: readRecords(sql, 'device_copy_tasks', userId, orgId),
        lists: readRecords(sql, 'device_copy_lists', userId, orgId),
        tags: readRecords(sql, 'device_copy_tags', userId, orgId),
        seriesHeads: readRecords(sql, 'device_copy_series_heads', userId, orgId),
        materializedOccurrences: readRecords(sql, 'device_copy_materialized_occurrences', userId, orgId),
      }
    },

    getCopyEpoch: ({ userId, orgId }) => epochs.get(scopeKey(userId, orgId)) ?? 0,

    subscribeCopy: ({ userId, orgId }, onChange) => {
      const key = scopeKey(userId, orgId)
      const set = listeners.get(key) ?? new Set<() => void>()
      set.add(onChange)
      listeners.set(key, set)
      return () => {
        set.delete(onChange)
      }
    },

    getOutboxEpoch: ({ userId }) => outboxEpochs.get(userId) ?? 0,

    subscribeOutbox: ({ userId }, onChange) => {
      const set = outboxListeners.get(userId) ?? new Set<() => void>()
      set.add(onChange)
      outboxListeners.set(userId, set)
      return () => {
        set.delete(onChange)
      }
    },

    rememberLastOrg: ({ userId, orgId, inboxTeamId, openedAt }) => {
      sql.runSync(
        `INSERT INTO device_copy_meta (user_id, org_id, loaded_at, opened_at, copy_loaded, inbox_team_id)
         VALUES (?, ?, ?, ?, 0, ?)
         ON CONFLICT(user_id, org_id) DO UPDATE SET
           opened_at = excluded.opened_at,
           signed_out_at = NULL,
           inbox_team_id = COALESCE(excluded.inbox_team_id, device_copy_meta.inbox_team_id)`,
        [userId, orgId, openedAt, openedAt, inboxTeamId],
      )
    },

    getLastOrg: ({ userId }) =>
      lastOrgFromRow(
        head(
          sql.getAllSync<LastOrgRow>(
            `SELECT user_id, org_id, inbox_team_id, opened_at, loaded_at, copy_loaded
             FROM device_copy_meta
             WHERE user_id = ?
             ORDER BY COALESCE(opened_at, loaded_at) DESC, org_id ASC
             LIMIT 1`,
            [userId],
          ),
        ),
      ),

    getLastOpened: () =>
      lastOrgFromRow(
        head(
          sql.getAllSync<LastOrgRow>(
            `SELECT user_id, org_id, inbox_team_id, opened_at, loaded_at, copy_loaded
             FROM device_copy_meta
             WHERE signed_out_at IS NULL
             ORDER BY COALESCE(opened_at, loaded_at) DESC, user_id ASC, org_id ASC
             LIMIT 1`,
          ),
        ),
      ),

    markSignedOut: ({ signedOutAt }) => {
      sql.runSync('UPDATE device_copy_meta SET signed_out_at = ? WHERE signed_out_at IS NULL', [signedOutAt])
    },

    enqueuePendingWrite: (write) => {
      sql.runSync(
        `INSERT INTO pending_writes
          (id, user_id, org_id, target_kind, target_id, action, payload, created_at, status, payload_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          write.id,
          write.userId,
          write.orgId,
          write.targetKind,
          write.targetId,
          write.action,
          write.payload,
          write.createdAt,
          write.status,
          write.payloadVersion ?? 0,
        ],
      )
      bumpOutbox(write.userId, [write.orgId])
    },

    listPendingWrites: ({ userId }) =>
      map(
        sql.getAllSync<WriteRow>(
          `SELECT ${WRITE_COLUMNS} FROM pending_writes WHERE user_id = ? ORDER BY created_at ASC, id ASC`,
          [userId],
        ),
        writeOfRow,
      ),

    settleCardWrite: (write) => {
      sql.runSync(
        `INSERT INTO settled_card_writes (${WRITE_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, org_id, id) DO UPDATE SET
           payload = excluded.payload,
           created_at = excluded.created_at,
           status = excluded.status,
           payload_version = excluded.payload_version`,
        [
          write.id,
          write.userId,
          write.orgId,
          write.targetKind,
          write.targetId,
          write.action,
          write.payload,
          write.createdAt,
          write.status,
          write.payloadVersion,
        ],
      )
      bump(write.userId, write.orgId)
    },

    listSettledCardWrites: ({ userId, orgId }) =>
      map(
        sql.getAllSync<WriteRow>(
          `SELECT ${WRITE_COLUMNS} FROM settled_card_writes
           WHERE user_id = ? AND org_id = ?
           ORDER BY created_at ASC, id ASC`,
          [userId, orgId],
        ),
        writeOfRow,
      ),

    dropSettledCardWrites: ({ userId, orgId, writeIds }) => {
      let changes = 0
      for (const writeId of writeIds) {
        changes += sql.runSync(`DELETE FROM settled_card_writes WHERE user_id = ? AND org_id = ? AND id = ?`, [
          userId,
          orgId,
          writeId,
        ]).changes
      }
      if (changes > 0) bump(userId, orgId)
    },

    markPendingWriteAccepted: ({ userId, writeId, payloadVersion }) => {
      const orgIds = outboxOrgIds('user_id = ? AND id = ?', [userId, writeId])
      // Stale version → leave the row; a newer coalesced payload still needs to drain.
      const result = sql.runSync(`DELETE FROM pending_writes WHERE user_id = ? AND id = ? AND payload_version = ?`, [
        userId,
        writeId,
        payloadVersion,
      ])
      if (result.changes > 0) bumpOutbox(userId, orgIds)
    },

    markPendingWriteRefused: ({ userId, writeId }) => {
      const orgIds = outboxOrgIds('user_id = ? AND id = ?', [userId, writeId])
      const result = sql.runSync(`UPDATE pending_writes SET status = ? WHERE user_id = ? AND id = ? AND status = ?`, [
        'refused',
        userId,
        writeId,
        'pending',
      ])
      if (result.changes === 0) return false
      bumpOutbox(userId, orgIds)
      return true
    },

    dropPendingWritesForTarget: ({ userId, targetId }) => {
      const orgIds = outboxOrgIds('user_id = ? AND target_id = ?', [userId, targetId])
      const result = sql.runSync(`DELETE FROM pending_writes WHERE user_id = ? AND target_id = ?`, [userId, targetId])
      if (result.changes > 0) bumpOutbox(userId, orgIds)
    },

    dropPendingWrite: ({ userId, writeId }) => {
      const orgIds = outboxOrgIds('user_id = ? AND id = ?', [userId, writeId])
      const result = sql.runSync(`DELETE FROM pending_writes WHERE user_id = ? AND id = ?`, [userId, writeId])
      if (result.changes > 0) bumpOutbox(userId, orgIds)
    },

    replacePendingWritePayload: ({ userId, writeId, payload }) => {
      const orgIds = outboxOrgIds('user_id = ? AND id = ?', [userId, writeId])
      const result = sql.runSync(
        `UPDATE pending_writes
         SET payload = ?, payload_version = payload_version + 1
         WHERE user_id = ? AND id = ? AND status = ?`,
        [payload, userId, writeId, 'pending'],
      )
      if (result.changes > 0) bumpOutbox(userId, orgIds)
    },

    dropDeviceCopyRecord: ({ userId, orgId, kind, id }) => {
      if (userId === '' || orgId === '' || id === '') return
      const table = TABLE_BY_KIND[kind]
      const result = sql.runSync(`DELETE FROM ${table} WHERE user_id = ? AND org_id = ? AND record_id = ?`, [
        userId,
        orgId,
        id,
      ])
      if (result.changes > 0) bump(userId, orgId)
    },

    remapAcceptedCreate: ({
      userId,
      orgId,
      createId,
      serverId,
      targetKind,
      writeId,
      payloadVersion,
      dropFollowers = false,
      idRefsOf,
      acceptedAt,
    }) => {
      if (createId === '' || serverId === '' || createId === serverId) return
      const table = TABLE_BY_KIND[targetKind]
      const source = head(
        sql.getAllSync<{ payload: string }>(
          `SELECT payload FROM ${table} WHERE user_id = ? AND org_id = ? AND record_id = ?`,
          [userId, orgId, createId],
        ),
      )
      const destination = source
        ? head(
            sql.getAllSync<{ record_id: string }>(
              `SELECT record_id FROM ${table} WHERE user_id = ? AND org_id = ? AND record_id = ?`,
              [userId, orgId, serverId],
            ),
          )
        : null
      type OutboxRow = { id: string; action: string; target_kind: PendingWriteTargetKind; payload: string }
      const retargeted = (row: OutboxRow): string | null =>
        retargetIn(row.payload, idRefsOf({ targetKind: row.target_kind, action: row.action }), createId, serverId)
      const followerRows = filter(
        sql.getAllSync<OutboxRow>(
          `SELECT id, action, target_kind, payload FROM pending_writes WHERE user_id = ? AND target_id = ?`,
          [userId, createId],
        ),
        (row) => row.action !== PENDING_CREATE_ACTION,
      )
      const rewriteRefs = targetKind === 'list' || targetKind === 'tag'
      const followerIds = new Set(map(followerRows, (row) => row.id))
      const crossRefWrites = rewriteRefs
        ? compact(
            map(
              sql.getAllSync<OutboxRow>(
                `SELECT id, action, target_kind, payload FROM pending_writes WHERE user_id = ? AND org_id = ?`,
                [userId, orgId],
              ),
              (row) => {
                if (row.id === writeId || followerIds.has(row.id)) return null
                const payload = retargeted(row)
                return payload === null ? null : { id: row.id, payload }
              },
            ),
          )
        : []
      const crossRefTasks = rewriteRefs
        ? compact(
            map(
              sql.getAllSync<{ record_id: string; payload: string }>(
                `SELECT record_id, payload FROM device_copy_tasks WHERE user_id = ? AND org_id = ?`,
                [userId, orgId],
              ),
              (row) => {
                const payload = retargetIn(row.payload, TASK_ROW_REFS, createId, serverId)
                return payload === null ? null : { record_id: row.record_id, payload }
              },
            ),
          )
        : []

      sql.execSync('BEGIN IMMEDIATE')
      try {
        if (source) {
          if (destination) {
            sql.runSync(`DELETE FROM ${table} WHERE user_id = ? AND org_id = ? AND record_id = ?`, [
              userId,
              orgId,
              createId,
            ])
          } else {
            sql.runSync(
              `UPDATE ${table} SET record_id = ?, payload = ? WHERE user_id = ? AND org_id = ? AND record_id = ?`,
              [serverId, retargetPayload(source.payload, serverId), userId, orgId, createId],
            )
          }
        }
        forEach(followerRows, (row) => {
          if (dropFollowers) {
            sql.runSync(`DELETE FROM pending_writes WHERE user_id = ? AND id = ?`, [userId, row.id])
            return
          }
          sql.runSync(`UPDATE pending_writes SET target_id = ?, payload = ? WHERE user_id = ? AND id = ?`, [
            serverId,
            retargeted(row) ?? row.payload,
            userId,
            row.id,
          ])
        })
        forEach(crossRefWrites, (row) => {
          sql.runSync(`UPDATE pending_writes SET payload = ? WHERE user_id = ? AND id = ?`, [
            row.payload,
            userId,
            row.id,
          ])
        })
        forEach(crossRefTasks, (row) => {
          sql.runSync(`UPDATE device_copy_tasks SET payload = ? WHERE user_id = ? AND org_id = ? AND record_id = ?`, [
            row.payload,
            userId,
            orgId,
            row.record_id,
          ])
        })
        // Only drop the create outbox row when the sent version still matches.
        // A mid-flight coalesce must keep the newer create payload and phone Create id.
        sql.runSync(`DELETE FROM pending_writes WHERE user_id = ? AND id = ? AND payload_version = ?`, [
          userId,
          writeId,
          payloadVersion,
        ])
        sql.runSync(`DELETE FROM accepted_creates WHERE accepted_at < ?`, [acceptedAt - ACCEPTED_CREATE_KEPT_MS])
        sql.runSync(
          `INSERT INTO accepted_creates
            (user_id, org_id, create_id, server_id, target_kind, drops_writes, accepted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, org_id, create_id) DO UPDATE SET
             server_id = excluded.server_id,
             target_kind = excluded.target_kind,
             drops_writes = excluded.drops_writes,
             accepted_at = excluded.accepted_at`,
          [userId, orgId, createId, serverId, targetKind, dropFollowers ? 1 : 0, acceptedAt],
        )
        sql.execSync('COMMIT')
      } catch (error) {
        sql.execSync('ROLLBACK')
        throw error
      }
      // Every accept path rewrites or deletes outbox rows; bumpOutbox also bumps this org's copy epoch.
      bumpOutbox(userId, [orgId])
    },

    getAcceptedCreate: ({ userId, orgId, createId, now }) => {
      const row = head(
        sql.getAllSync<{ server_id: string; target_kind: PendingWriteTargetKind; drops_writes: number }>(
          `SELECT server_id, target_kind, drops_writes FROM accepted_creates
           WHERE user_id = ? AND org_id = ? AND create_id = ? AND accepted_at >= ?`,
          [userId, orgId, createId, now - ACCEPTED_CREATE_KEPT_MS],
        ),
      )
      return row ? { serverId: row.server_id, targetKind: row.target_kind, dropsWrites: row.drops_writes === 1 } : null
    },
  }

  return store
}
