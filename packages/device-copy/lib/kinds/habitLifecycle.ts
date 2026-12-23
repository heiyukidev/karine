import { occurrenceWriteArgs } from '@karine/types/series'
import { assign, get, trim } from 'lodash'

import type { PendingWriteRecord } from '../deviceCopyStore'
import type { TaskServer } from '../pendingWriteCloud'
import type { IntentOf } from '../intents'
import { defineKind, parsedPayload, withRecurrence, type Kind } from './kind'

const decode = (write: PendingWriteRecord): { taskId: string } | null => {
  const parsed = parsedPayload(write)
  if (!parsed) return null
  const taskId = trim(String(get(parsed, 'taskId') ?? write.targetId))
  return taskId === '' ? null : { taskId }
}

/** Pause and reenable of a Habit: one write per Series head, painted on the head's `isActive`. */
export function habitLifecycleKind<T extends 'pauseHabit' | 'reenableHabit'>(
  action: 'habitPause' | 'habitReenable',
  intent: T,
  send: (server: TaskServer, args: { taskId: string }) => Promise<unknown>,
): Kind<T> {
  const isActive = action === 'habitReenable'
  return defineKind({
    action,
    targetKind: 'task',
    intent,
    idRefs: ['taskId'],

    commit: (ctx, given) => {
      const rawTaskId = trim((given as { taskId: string }).taskId)
      if (ctx.userId === '' || ctx.orgId === '' || rawTaskId === '') return { ok: false, reason: 'forbidden' }
      const targetId = trim(get(occurrenceWriteArgs(rawTaskId), 'baseTaskId'))
      if (targetId === '') return { ok: false, reason: 'forbidden' }
      ctx.put({
        id: `pending:${action}:${targetId}:${ctx.now}`,
        targetKind: 'task',
        targetId,
        action,
        payload: { taskId: targetId },
        merge: (previous, next, existing) => assign({}, previous, next, { taskId: existing.targetId }),
      })
      return { ok: true }
    },

    intentOf: (write) => {
      const args = decode(write)
      return args ? ({ type: intent, taskId: args.taskId } as IntentOf<T>) : null
    },

    paint: (row) => withRecurrence(row, { isActive }),

    decode,
    send: (server, args) => send(server, { taskId: args.taskId }),
  })
}
