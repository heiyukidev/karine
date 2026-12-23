import { addExceptionOccurrence, occurrenceWriteArgs } from '@karine/types/series'
import { assign, find, get, isArray, isEmpty, isPlainObject, isString, trim } from 'lodash'

import type { PendingWriteRecord } from '../deviceCopyStore'
import type { DeletePendingWriteArgs } from '../pendingWriteCloud'
import {
  defined,
  defineKind,
  dropRefusedCreate,
  numberOrUndefined,
  numbersOf,
  parsedPayload,
  payloadOf,
  stringOrUndefined,
  WHOLE_TARGET,
  withRecurrence,
  type CommitContext,
  type Row,
} from './kind'
import { currentExceptionOccurrences } from './namedStatus'

const decode = (write: PendingWriteRecord): DeletePendingWriteArgs | null => {
  const parsed = parsedPayload(write)
  const taskId = trim(trim(String(get(parsed, 'taskId') ?? '')) || write.targetId)
  if (taskId === '') return null
  const deleteAllNext = get(parsed, 'deleteAllNext')
  const occurrenceDueTime = get(parsed, 'occurrenceDueTime')
  return assign(
    { taskId },
    defined({
      deleteAllNext: typeof deleteAllNext === 'boolean' ? deleteAllNext : undefined,
      occurrenceDueTime: typeof occurrenceDueTime === 'number' ? occurrenceDueTime : undefined,
    }),
  )
}

const isSeries = (row: Row): boolean => trim(String(get(row, ['recurrence', 'rrule']) ?? '')) !== ''

/** The target as the list paints it, or the Series head the copy holds for it. */
const targetRow = (ctx: CommitContext, targetId: string): Row => {
  const painted = ctx.paintedTask(targetId)
  if (isSeries(painted)) return painted
  const copy = ctx.store.getDeviceCopy({ userId: ctx.userId, orgId: ctx.orgId })
  const head = find(copy?.seriesHeads ?? [], (record) => record.id === targetId)
  if (!head) return painted
  try {
    const parsed: unknown = JSON.parse(head.payload)
    return isPlainObject(parsed) ? (parsed as Row) : painted
  } catch {
    return painted
  }
}

const rowIdOf = (row: Row): string => trim(String(get(row, '_id') || get(row, 'id') || ''))

const memberSlot = (row: Row): number | undefined =>
  numberOrUndefined(get(row, 'originalOccurrenceDueTime')) ?? numberOrUndefined(get(row, 'dueTime'))

/**
 * Hard delete, scoped the way the server scopes it: a slot on a running Series takes that
 * occurrence, any other delete on a Series takes the root and every member, and a plain Task goes
 * alone. Aimed at a refused Create id it drops that id locally; aimed at a pending one, the drain
 * drops both before the create is sent (ADR-0008). The server gone counts as done.
 */
export const deleteTask = defineKind({
  action: 'delete',
  targetKind: 'task',
  intent: 'deleteTask',
  idRefs: ['taskId', 'seriesRootId'],

  commit: (ctx, intent) => {
    const { baseTaskId, slot } = occurrenceWriteArgs(intent.taskId, intent.occurrenceDueTime)
    const targetId = trim(baseTaskId)
    if (ctx.userId === '' || ctx.orgId === '' || targetId === '') return { ok: false, reason: 'forbidden' }
    if (dropRefusedCreate(ctx, 'task', targetId)) return { ok: true }
    const target = targetRow(ctx, targetId)
    const onSlot = isSeries(target) && typeof slot === 'number' && get(target, ['recurrence', 'isActive']) !== false
    const wholeSeries = isSeries(target) && !onSlot
    ctx.put({
      id: `pending:delete:${targetId}:${ctx.now}`,
      targetKind: 'task',
      targetId,
      action: 'delete',
      payload: assign(
        { taskId: targetId },
        defined({
          deleteAllNext: intent.deleteAllNext,
          occurrenceDueTime: slot,
          // An older build paints these after a rollback, and its next slot write starts from them.
          exceptionOccurrences:
            onSlot && intent.deleteAllNext !== true
              ? addExceptionOccurrence(currentExceptionOccurrences(ctx, targetId), slot)
              : undefined,
          seriesRootId: wholeSeries ? trim(String(get(target, ['recurrence', 'rootTaskId']) || targetId)) : undefined,
        }),
      ),
    })
    return { ok: true }
  },

  intentOf: (write) => {
    const args = decode(write)
    return args ? assign({ type: 'deleteTask' as const }, args) : null
  },

  /**
   * Hides the row until the server answers. A slot on a Series lays only that slot on the head's
   * exceptions, never the list it stored, so only its card goes (KAR-112). A cut from a slot on
   * ends the head the slot before, as the server does. A refused delete brings the row back
   * (ADR-0010).
   */
  paint: (row, write) => {
    if (write.status === 'refused') return row
    const payload = payloadOf(write)
    const slot = numberOrUndefined(get(payload, 'occurrenceDueTime'))
    if (slot === undefined || isString(get(payload, 'seriesRootId')) || !isSeries(row)) return null
    if (get(payload, 'deleteAllNext') === true) {
      if (rowIdOf(row) !== write.targetId) return null
      const endAt = numberOrUndefined(get(row, ['recurrence', 'endAt'])) ?? Infinity
      return withRecurrence(row, { endAt: Math.min(endAt, slot - 1) })
    }
    const current = numbersOf(get(row, ['recurrence', 'exceptionOccurrences'])) ?? []
    return withRecurrence(row, { exceptionOccurrences: addExceptionOccurrence(current, slot) })
  },

  /**
   * A deleted Series takes its root and every member, whatever row the delete was made from. A
   * cut takes the members from its slot on. Any other delete paints only its target.
   */
  reach: (write) => {
    const payload = payloadOf(write)
    const rootId = trim(stringOrUndefined(get(payload, 'seriesRootId')) ?? '')
    if (!isEmpty(rootId)) {
      return (row) => rowIdOf(row) === rootId || get(row, ['recurrence', 'rootTaskId']) === rootId
    }
    const slot = numberOrUndefined(get(payload, 'occurrenceDueTime'))
    if (get(payload, 'deleteAllNext') !== true || slot === undefined) return null
    return (row) => get(row, ['recurrence', 'rootTaskId']) === write.targetId && (memberSlot(row) ?? -Infinity) >= slot
  },

  /**
   * A slot delete on a running Series touches that slot, and a cut every slot from it on. A
   * whole-Series or plain delete, or a slot row an older build stored without the head's
   * exceptions, takes the whole target (KAR-43).
   */
  span: (write) => {
    const payload = payloadOf(write)
    const slot = numberOrUndefined(get(payload, 'occurrenceDueTime'))
    if (slot === undefined || isString(get(payload, 'seriesRootId'))) return WHOLE_TARGET
    if (get(payload, 'deleteAllNext') === true) return { from: slot, to: Infinity }
    return isArray(get(payload, 'exceptionOccurrences')) ? { from: slot, to: slot } : WHOLE_TARGET
  },

  decode,
  send: (server, args) => server.deleteTask(args),
  goneIsDone: true,
})
