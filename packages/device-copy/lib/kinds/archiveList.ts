import { assign, get, trim } from 'lodash'

import type { PendingWriteRecord } from '../deviceCopyStore'
import type { IntentOf, WriteResult } from '../intents'
import type { TaskServer } from '../pendingWriteCloud'
import { storedTargetId } from './catalog'
import { defineKind, type CommitContext, type Kind } from './kind'

const storedListId = (write: PendingWriteRecord): string => storedTargetId(write, 'listId')

/**
 * Archive and restore of a List: paint sets the row's `isActive`, so the List leaves (or rejoins)
 * the drawer at once and Manage Lists shows it under Archived. The server checks the owner and
 * refuses the Inbox.
 */
function listArchiveKind<T extends 'archiveList' | 'unarchiveList'>(spec: {
  intent: T
  action: 'archive' | 'unarchive'
  send: (server: TaskServer, args: { teamId: string }) => Promise<unknown>
}): Kind<T> {
  return defineKind({
    action: spec.action,
    targetKind: 'list',
    intent: spec.intent,
    idRefs: ['listId'],

    commit: (ctx: CommitContext, intent: IntentOf<T>): WriteResult => {
      const listId = trim(String(get(intent, 'listId') ?? ''))
      if (ctx.userId === '' || ctx.orgId === '' || listId === '') return { ok: false, reason: 'forbidden' }
      ctx.put({
        id: `pending:${spec.action}:list:${listId}:${ctx.now}`,
        targetKind: 'list',
        targetId: listId,
        action: spec.action,
        payload: { listId },
      })
      return { ok: true }
    },

    intentOf: (write) => {
      const listId = storedListId(write)
      return listId === '' ? null : ({ type: spec.intent, listId } as IntentOf<T>)
    },

    paint: (row) => assign({}, row, { isActive: spec.action === 'unarchive' }),

    decode: (write) => {
      const listId = storedListId(write)
      return listId === '' ? null : { teamId: listId }
    },
    send: spec.send,
  })
}

/** Archives a List: it leaves the drawer and pickers, and its Tasks stay. */
export const archiveList = listArchiveKind({
  intent: 'archiveList',
  action: 'archive',
  send: (server, args) => server.archiveList(args),
})

/** Restores an archived List to the drawer. */
export const unarchiveList = listArchiveKind({
  intent: 'unarchiveList',
  action: 'unarchive',
  send: (server, args) => server.unarchiveList(args),
})
