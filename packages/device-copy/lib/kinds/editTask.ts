import { assign, get, has, includes, isArray, isEmpty, isPlainObject, isString, map, trim } from 'lodash'

import type { EditPendingScope, EditPendingWriteArgs, EditPendingWritePatch } from '../pendingWriteCloud'
import { defined, defineKind, numberOrUndefined, parsedPayload, payloadOf, stringOrUndefined, type Row } from './kind'

const SCOPES: EditPendingScope[] = ['thisOccurrence', 'following']

type ParsedEdit = { taskId: string; scope?: EditPendingScope; patch: EditPendingWritePatch }

const stringField = (patch: object, key: string): string | undefined => {
  if (!has(patch, key)) return undefined
  const value = get(patch, key)
  return isString(value) ? value : undefined
}

const dueTimeField = (value: unknown): number | null | undefined => {
  if (value === undefined) return undefined
  if (value === null) return null
  return typeof value === 'number' ? value : undefined
}

const recurrencePatch = (value: unknown): EditPendingWritePatch['recurrence'] | undefined => {
  if (value === undefined) return undefined
  if (value === null) return null
  if (!isPlainObject(value)) return undefined
  const rrule = trim(String(get(value, 'rrule') ?? ''))
  const timezone = trim(String(get(value, 'timezone') ?? ''))
  const isActive = get(value, 'isActive')
  if (rrule === '' || timezone === '' || typeof isActive !== 'boolean') return undefined
  const exceptionOccurrences = get(value, 'exceptionOccurrences')
  return assign(
    { rrule, timezone, isActive },
    defined({
      exceptionOccurrences: isArray(exceptionOccurrences)
        ? map(exceptionOccurrences, (item) => Number(item))
        : undefined,
      endAt: numberOrUndefined(get(value, 'endAt')),
      previousTaskId: stringOrUndefined(get(value, 'previousTaskId')),
      rootTaskId: stringOrUndefined(get(value, 'rootTaskId')),
    }),
  )
}

/** The fields an edit may send, narrowed to the types the server takes. */
const editPatch = (patch: object): EditPendingWritePatch => {
  const tagIds = get(patch, 'tagIds')
  return defined({
    title: stringField(patch, 'title'),
    description: stringField(patch, 'description'),
    priority: stringField(patch, 'priority'),
    teamId: stringField(patch, 'teamId'),
    dueTime: dueTimeField(get(patch, 'dueTime')),
    tagIds: isArray(tagIds) ? map(tagIds, (id) => String(id)) : undefined,
    recurrence: recurrencePatch(get(patch, 'recurrence')),
  })
}

const parseEdit = (payload: Row | null): ParsedEdit | null => {
  const patch: unknown = get(payload, 'patch')
  if (!isPlainObject(patch)) return null
  const scope = get(payload, 'scope')
  return {
    taskId: trim(String(get(payload, 'taskId') ?? '')),
    ...(scope === 'thisOccurrence' || scope === 'following' ? { scope } : {}),
    patch: editPatch(patch as object),
  }
}

/**
 * A field edit. It aims at the id the caller holds, a Virtual id included, and folds into the
 * Pending edit of the same Task so one write carries every field.
 */
export const editTask = defineKind({
  action: 'edit',
  targetKind: 'task',
  intent: 'editTask',
  idRefs: ['taskId', 'patch.teamId', 'patch.tagIds[]'],

  commit: (ctx, intent) => {
    const targetId = trim(intent.taskId)
    if (ctx.userId === '' || ctx.orgId === '' || targetId === '' || !isPlainObject(intent.patch)) {
      return { ok: false, reason: 'forbidden' }
    }
    const scope = intent.scope
    if (scope !== undefined && !includes(SCOPES, scope)) return { ok: false, reason: 'forbidden' }
    if (has(intent.patch, 'recurrence') && scope === undefined) return { ok: false, reason: 'scope_needed' }
    const patch = defined(assign({}, intent.patch))
    if (isEmpty(patch)) return { ok: true }
    ctx.put({
      id: `pending:edit:${targetId}:${ctx.now}`,
      targetKind: 'task',
      targetId,
      action: 'edit',
      payload: { taskId: targetId, ...(scope ? { scope } : {}), patch },
      merge: (previous, next, existing) => {
        const stored = get(previous, 'scope')
        const nextScope = scope ?? (stored === 'thisOccurrence' || stored === 'following' ? stored : undefined)
        const previousPatch = get(previous, 'patch')
        return {
          taskId: existing.targetId,
          ...(nextScope ? { scope: nextScope } : {}),
          patch: assign({}, isPlainObject(previousPatch) ? previousPatch : {}, get(next, 'patch')),
        }
      },
    })
    return { ok: true }
  },

  intentOf: (write) => {
    const parsed = parseEdit(parsedPayload(write))
    if (!parsed) return null
    return defined({
      type: 'editTask' as const,
      taskId: trim(parsed.taskId) || write.targetId,
      patch: parsed.patch,
      scope: parsed.scope,
    })
  },

  paint: (row, write) => {
    const patch = get(payloadOf(write), 'patch')
    return isPlainObject(patch) ? assign({}, row, patch) : row
  },

  decode: (write): EditPendingWriteArgs | null => {
    const parsed = parseEdit(parsedPayload(write))
    if (!parsed) return null
    const taskId = trim(parsed.taskId || write.targetId)
    if (taskId === '') return null
    return assign({ taskId }, parsed.patch, parsed.scope === 'following' ? { updateAllNext: true } : {})
  },
  send: (server, args) => server.updateTask(args),
})
