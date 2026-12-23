import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import {
  createDeviceCopyTables,
  openDeviceCopy,
  type DeviceCopy,
  type Server,
  type Sql,
  type SqlValue,
} from '@karine/device-copy'
import type { ReviewDecision, ReviewKind } from '@karine/types/catch-up'
import type { ConvexReactClient } from 'convex/react'
import { openDatabaseAsync, openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite'
import { InteractionManager } from 'react-native'

import { convex } from '@/lib/convexClient'
import { reactNativeStorageUploadFetch } from '@/logic/attach/storageUpload'
import { deviceDatabase } from '@/logic/deviceDatabase'
import { newPhoneCreateId } from '@/logic/phoneCreateId'
import { openRefusalRouting, type RefusalRouting } from '@/logic/refusalRouting'

/** Binds each TaskServer method to one Convex mutation. */
export function convexTaskServer(client: ConvexReactClient): Server {
  return {
    subscribeOnline: (onChange) => {
      onChange(client.connectionState().isWebSocketConnected)
      return client.subscribeToConnectionState((state) => {
        onChange(state.isWebSocketConnected)
      })
    },
    createTask: (args) =>
      client.mutation(api.tasks.createForCurrentUser, {
        title: args.title,
        teamId: args.teamId,
        createId: args.createId,
        description: args.description,
        tagIds: args.tagIds,
        priority: args.priority,
        dueTime: args.dueTime,
        timezone: args.timezone,
        recurrence: args.recurrence,
        attachmentStorageIds: args.attachmentStorageIds as Id<'_storage'>[] | undefined,
      }),
    updateTask: (args) =>
      client.mutation(api.tasks.updateForCurrentUser, {
        taskId: args.taskId,
        title: args.title,
        description: args.description,
        tagIds: args.tagIds,
        priority: args.priority,
        teamId: args.teamId,
        dueTime: args.dueTime,
        recurrence: args.recurrence,
        updateAllNext: args.updateAllNext,
      }),
    deleteTask: (args) =>
      client.mutation(api.tasks.deleteForCurrentUser, {
        taskId: args.taskId,
        deleteAllNext: args.deleteAllNext,
        occurrenceDueTime: args.occurrenceDueTime,
      }),
    completeTask: (args) =>
      client.mutation(api.tasks.markAsCompleted, {
        taskId: args.taskId,
        occurrenceDueTime: args.occurrenceDueTime,
      }),
    archiveTask: (args) =>
      client.mutation(api.tasks.archiveForCurrentUser, {
        taskId: args.taskId,
        occurrenceDueTime: args.occurrenceDueTime,
        archiveAllNext: args.archiveAllNext,
      }),
    unarchiveTask: (args) => client.mutation(api.tasks.unarchiveForCurrentUser, { taskId: args.taskId }),
    uncompleteTask: (args) =>
      client.mutation(api.tasks.markAsUncompleted, {
        taskId: args.taskId,
        occurrenceDueTime: args.occurrenceDueTime,
      }),
    pauseHabit: (args) => client.mutation(api.tasks.pauseSeriesForCurrentUser, { taskId: args.taskId }),
    reenableHabit: (args) => client.mutation(api.tasks.reenableSeriesForCurrentUser, { taskId: args.taskId }),
    applyCatchUp: (args) =>
      client.mutation(api.review.applyReviewDecisionForCurrentUser, {
        orgId: args.orgId,
        kind: args.kind as ReviewKind,
        decision: args.decision as ReviewDecision | 'do',
        taskId: args.taskId,
        timezone: args.timezone,
        date: args.date,
      }),
    createList: (args) =>
      client.mutation(api.teams.createForCurrentUser, {
        name: args.name,
        orgId: args.orgId,
        createId: args.createId,
        pictureUrl: args.pictureUrl,
      }),
    updateList: (args) =>
      client.mutation(api.teams.updateForCurrentUser, {
        teamId: args.teamId,
        name: args.name,
        pictureUrl: args.pictureUrl,
        kind: args.kind,
      }),
    archiveList: (args) => client.mutation(api.teams.archiveForCurrentUser, { teamId: args.teamId }),
    unarchiveList: (args) => client.mutation(api.teams.unarchiveForCurrentUser, { teamId: args.teamId }),
    deleteList: (args) => client.mutation(api.teams.deleteForCurrentUser, { teamId: args.teamId }),
    createTag: (args) =>
      client.mutation(api.tags.createForCurrentUser, {
        title: args.title,
        teamId: args.teamId,
        createId: args.createId,
        color: args.color,
      }),
    updateTag: (args) =>
      client.mutation(api.tags.updateForCurrentUser, {
        tagId: args.tagId,
        title: args.title,
        color: args.color,
        status: args.status,
      }),
    deleteTag: (args) => client.mutation(api.tags.deleteForCurrentUser, { tagId: args.tagId }),
    generateUploadUrl: () => client.mutation(api.tasks.generateUploadUrl, {}),
    putAttachment: reactNativeStorageUploadFetch,
    registerAttachment: (args) =>
      client.mutation(api.tasks.registerTaskAttachmentUpload, {
        storageId: args.storageId as Id<'_storage'>,
        contentType: args.contentType,
        fileName: args.fileName,
        sizeBytes: args.sizeBytes,
      }),
  }
}

const DATABASE_NAME = 'karine-device-copy.db'

const database = deviceDatabase<SQLiteDatabase>({
  openAsync: () => openDatabaseAsync(DATABASE_NAME),
  openSync: () => openDatabaseSync(DATABASE_NAME),
  setUp: (db) => createDeviceCopyTables((sql) => db.execAsync(sql)),
  close: (db) => db.closeAsync(),
})

/**
 * Opens the database and creates its tables before the first sync read. On web a sync call
 * gives up after about a million spins (well under a second), so the worker must have loaded,
 * and done the slow first writes of a new database, before one is made. The root layout holds
 * every read until this settles, since a read during setup is refused.
 */
export const prepareDeviceCopy = (): Promise<void> => database.prepare()

const expoSql = (db: SQLiteDatabase): Sql => ({
  execSync: (statement) => {
    db.execSync(statement)
  },
  runSync: (statement, params = []) => ({ changes: db.runSync(statement, params).changes }),
  getAllSync: <T>(statement: string, params: SqlValue[] = []) => db.getAllSync(statement, params) as T[],
})

let deviceCopy: DeviceCopy | null = null

/** The phone's Device copy: one database and one drain for the process. */
export const getDeviceCopy = (): DeviceCopy => {
  if (!deviceCopy) {
    deviceCopy = openDeviceCopy({
      sql: expoSql(database.get()),
      server: convexTaskServer(convex),
      ids: { newCreateId: newPhoneCreateId },
      defer: (work) => {
        InteractionManager.runAfterInteractions(() => {
          work()
        })
      },
    })
  }
  return deviceCopy
}

let refusalRouting: RefusalRouting | null = null

/** Where the phone shows each Refused write: one routing shared by the app-wide Alert and every Review stack. */
export const getRefusalRouting = (): RefusalRouting => {
  refusalRouting ??= openRefusalRouting()
  return refusalRouting
}
