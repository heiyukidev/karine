import type { PendingWriteRecord } from '../deviceCopyStore'
import type { IntentType, WriteIntent, WriteResult } from '../intents'
import { archiveList, unarchiveList } from './archiveList'
import { archiveTask } from './archiveTask'
import { catchUp } from './catchUp'
import { completeTask } from './completeTask'
import { createList } from './createList'
import { createTag } from './createTag'
import { createTask } from './createTask'
import { deleteList } from './deleteList'
import { deleteTag } from './deleteTag'
import { deleteTask } from './deleteTask'
import { editList } from './editList'
import { editTag } from './editTag'
import { editTask } from './editTask'
import type { CommitContext, Kind, StoredKind } from './kind'
import { pauseHabit } from './pauseHabit'
import { reenableHabit } from './reenableHabit'
import { habitRestore, habitUndo } from './retiredHabit'
import { unarchiveTask } from './unarchiveTask'
import { uncompleteTask } from './uncompleteTask'

/**
 * The closed kind table: one kind per intent. Adding an intent without a kind here is a type
 * error, so every intent can commit, send, settle, and paint.
 */
const BY_INTENT: { [T in IntentType]: Kind<T> } = {
  createTask,
  editTask,
  completeTask,
  uncompleteTask,
  archiveTask,
  unarchiveTask,
  deleteTask,
  createList,
  editList,
  archiveList,
  unarchiveList,
  deleteList,
  createTag,
  editTag,
  deleteTag,
  pauseHabit,
  reenableHabit,
  catchUp,
}

/** Kinds no intent makes any more. Rows older bundles queued still drain through them. */
const STORED_ONLY: readonly StoredKind[] = [habitRestore, habitUndo]

const storedKey = (write: Pick<PendingWriteRecord, 'targetKind' | 'action'>): string =>
  `${write.targetKind}:${write.action}`

/**
 * Every kind an outbox row may carry, by the `(targetKind, action)` it stores. Built from the
 * table above, so a kind added there drains without a second list; two kinds that store the
 * same pair would shadow one another, so loading fails instead.
 */
const BY_STORED_KEY = new Map<string, StoredKind>()
for (const kind of [...Object.values<StoredKind>(BY_INTENT), ...STORED_ONLY]) {
  if (BY_STORED_KEY.has(storedKey(kind))) throw new Error(`Two kinds store ${storedKey(kind)}`)
  BY_STORED_KEY.set(storedKey(kind), kind)
}

/** The kind that commits this intent. */
export const kindOfIntent = (intent: WriteIntent): Kind => BY_INTENT[intent.type] as Kind

/** One intent through its kind's local commit: the copy row a create needs, then one Pending write. */
export const commitLocally = (ctx: CommitContext, intent: WriteIntent): WriteResult => {
  // The table pairs each intent type with its own kind, which TypeScript cannot see through the union.
  const commit = BY_INTENT[intent.type].commit as ((ctx: CommitContext, intent: WriteIntent) => WriteResult) | undefined
  return commit ? commit(ctx, intent) : { ok: false, reason: 'forbidden' }
}

/** The kind of a stored row, by its `(targetKind, action)`. Undefined for a row no kind reads. */
export const kindOfWrite = (write: Pick<PendingWriteRecord, 'targetKind' | 'action'>): StoredKind | undefined =>
  BY_STORED_KEY.get(storedKey(write))
