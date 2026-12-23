import { addExceptionOccurrence, occurrenceWriteArgs, removeExceptionOccurrence } from '@karine/types/series'
import { TaskStatus } from '@karine/types'
import { assign, compact, filter, find, get, isArray, isPlainObject, last, map, sortBy, trim } from 'lodash'

import type { PendingWriteRecord } from '../deviceCopyStore'
import type { IntentOf, WriteIntent } from '../intents'
import type { NamedStatusPendingWriteArgs, TaskServer } from '../pendingWriteCloud'
import {
  defined,
  defineKind,
  numberOrUndefined,
  numbersOf,
  parsedPayload,
  payloadOf,
  withRecurrence,
  type CommitContext,
  type Kind,
  type Row,
} from './kind'

export type NamedStatusAction = 'complete' | 'archive' | 'unarchive' | 'uncomplete'

type NamedIntentType = 'completeTask' | 'archiveTask' | 'unarchiveTask' | 'uncompleteTask'

const statusPatchFor = (action: NamedStatusAction, now: number): { status: string; completedAt?: number | null } => {
  if (action === 'complete') return { status: TaskStatus.completed, completedAt: now }
  if (action === 'archive') return { status: TaskStatus.archived }
  // Unarchive and uncomplete return the Task to active with no completedAt.
  return { status: TaskStatus.active, completedAt: null }
}

/** The server takes one occurrence per write, so writes on different occurrences of a Series never merge. */
const isSameSlot = (write: PendingWriteRecord, occurrenceDueTime: number | undefined): boolean =>
  numberOrUndefined(get(payloadOf(write), 'occurrenceDueTime')) === occurrenceDueTime

/** The latest Pending slot write already holds the list; a refused one never counts (ADR-0017). */
const pendingExceptionOccurrences = (ctx: CommitContext, targetId: string): number[] | undefined =>
  last(
    compact(
      map(
        sortBy(
          filter(
            ctx.store.listPendingWrites({ userId: ctx.userId }),
            (write) =>
              write.status === 'pending' &&
              write.orgId === ctx.orgId &&
              write.targetKind === 'task' &&
              write.targetId === targetId,
          ),
          'createdAt',
        ),
        (write) => numbersOf(get(payloadOf(write), 'exceptionOccurrences')),
      ),
    ),
  )

const copyExceptionOccurrences = (ctx: CommitContext, targetId: string): number[] => {
  const copy = ctx.store.getDeviceCopy({ userId: ctx.userId, orgId: ctx.orgId })
  const record = find([...(copy?.seriesHeads ?? []), ...(copy?.tasks ?? [])], (row) => row.id === targetId)
  if (!record) return []
  try {
    return numbersOf(get(JSON.parse(record.payload), ['recurrence', 'exceptionOccurrences'])) ?? []
  } catch {
    return []
  }
}

/** The head's exceptions as the next slot write starts from them. */
export const currentExceptionOccurrences = (ctx: CommitContext, targetId: string): number[] =>
  pendingExceptionOccurrences(ctx, targetId) ?? copyExceptionOccurrences(ctx, targetId)

/** The head's exceptions once this write's own slot is settled or reopened. */
const withSlot = (action: NamedStatusAction, current: number[], slot: number): number[] => {
  if (action === 'uncomplete') return removeExceptionOccurrence(current, slot)
  if (action === 'complete' || action === 'archive') return addExceptionOccurrence(current, slot)
  return current
}

const mergeNamed = (previous: Row, next: Row, existing: PendingWriteRecord): Row => {
  const merged = assign({}, previous, next, { taskId: existing.targetId })
  if (typeof get(merged, 'occurrenceDueTime') !== 'number') return merged
  return defined({
    taskId: merged.taskId,
    occurrenceDueTime: merged.occurrenceDueTime,
    archiveAllNext: merged.archiveAllNext,
    exceptionOccurrences: merged.exceptionOccurrences,
  })
}

const decodeNamed =
  (action: NamedStatusAction) =>
  (write: PendingWriteRecord): NamedStatusPendingWriteArgs | null => {
    const parsed = parsedPayload(write)
    if (!parsed) return null
    const taskId = trim(trim(String(get(parsed, 'taskId') ?? '')) || write.targetId)
    if (taskId === '') return null
    const archiveAllNext = get(parsed, 'archiveAllNext')
    return assign(
      { taskId },
      defined({
        occurrenceDueTime: numberOrUndefined(get(parsed, 'occurrenceDueTime')),
        archiveAllNext: action === 'archive' && typeof archiveAllNext === 'boolean' ? archiveAllNext : undefined,
      }),
    )
  }

const intentOfNamed = (
  action: NamedStatusAction,
  intent: NamedIntentType,
  write: PendingWriteRecord,
): WriteIntent | null => {
  const args = decodeNamed(action)(write)
  if (!args) return null
  if (intent === 'unarchiveTask') return { type: intent, taskId: args.taskId }
  if (intent === 'archiveTask') return assign({ type: intent }, args)
  return assign({ type: intent }, defined({ taskId: args.taskId, occurrenceDueTime: args.occurrenceDueTime }))
}

/**
 * Complete, archive, unarchive and uncomplete share one shape on disk. A Series slot write
 * stores the head's exceptions after it, which an older build paints after a rollback; any other
 * carries the status it paints.
 */
export function namedStatusKind<T extends NamedIntentType>(
  action: NamedStatusAction,
  intent: T,
  send: (server: TaskServer, args: NamedStatusPendingWriteArgs) => Promise<unknown>,
): Kind<T> {
  return defineKind({
    action,
    targetKind: 'task',
    intent,
    idRefs: ['taskId'],

    commit: (ctx: CommitContext, given: IntentOf<Exclude<T, null>>) => {
      const rawTaskId = trim(get(given, 'taskId'))
      if (ctx.userId === '' || ctx.orgId === '' || rawTaskId === '') return { ok: false, reason: 'forbidden' }
      const { baseTaskId, slot } = occurrenceWriteArgs(rawTaskId, get(given, 'occurrenceDueTime'))
      const targetId = trim(baseTaskId)
      if (targetId === '') return { ok: false, reason: 'forbidden' }
      const hasSlot = typeof slot === 'number'
      const occurrenceDueTime = hasSlot ? slot : undefined
      ctx.put({
        id: hasSlot ? `pending:${action}:${targetId}:${slot}:${ctx.now}` : `pending:${action}:${targetId}:${ctx.now}`,
        targetKind: 'task',
        targetId,
        action,
        payload: defined({
          taskId: targetId,
          occurrenceDueTime,
          archiveAllNext: action === 'archive' ? (get(given, 'archiveAllNext') as boolean | undefined) : undefined,
          statusPatch: hasSlot ? undefined : statusPatchFor(action, ctx.now),
          exceptionOccurrences: hasSlot
            ? withSlot(action, currentExceptionOccurrences(ctx, targetId), slot)
            : undefined,
        }),
        same: (write) => isSameSlot(write, occurrenceDueTime),
        merge: mergeNamed,
      })
      return { ok: true }
    },

    intentOf: (write) => intentOfNamed(action, intent, write),

    /**
     * A slot write lays only its own slot on the head, never the list it stored, which may hold
     * the slot of a write the server later refuses (KAR-112).
     */
    paint: (row, write) => {
      const payload = payloadOf(write)
      const slot = numberOrUndefined(get(payload, 'occurrenceDueTime'))
      if (slot !== undefined) {
        if (!isArray(get(payload, 'exceptionOccurrences'))) return row
        const current = numbersOf(get(row, ['recurrence', 'exceptionOccurrences'])) ?? []
        return withRecurrence(row, { exceptionOccurrences: withSlot(action, current, slot) })
      }
      const statusPatch = get(payload, 'statusPatch')
      if (isPlainObject(statusPatch)) return assign({}, row, statusPatch)
      return assign({}, row, statusPatchFor(action, write.createdAt))
    },

    decode: decodeNamed(action),
    send,
  })
}
