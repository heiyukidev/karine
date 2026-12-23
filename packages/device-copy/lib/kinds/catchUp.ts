import { reviewDateMovePatch } from '@karine/task-logic/review-season'
import { TaskStatus } from '@karine/types'
import {
  REVIEW_DATE_MOVE_DECISIONS,
  REVIEW_DECISION,
  parseReviewDecision,
  parseReviewKind,
  type ReviewDecision,
  type ReviewKind,
} from '@karine/types/catch-up'
import { occurrenceWriteArgs } from '@karine/types/series'
import { assign, get, includes, trim } from 'lodash'

import type { PendingWriteRecord } from '../deviceCopyStore'
import type { CatchUpPendingWriteArgs } from '../pendingWriteCloud'
import { defined, defineKind, parsedPayload, type Row } from './kind'

const statusPatchFor = (decision: ReviewDecision, now: number): Row | undefined => {
  if (decision === REVIEW_DECISION.done) return { status: TaskStatus.completed, completedAt: now }
  if (decision === REVIEW_DECISION.archive) return { status: TaskStatus.archived }
  return undefined
}

const decode = (write: PendingWriteRecord): CatchUpPendingWriteArgs | null => {
  const parsed = parsedPayload(write)
  if (!parsed) return null
  const orgId = trim(String(get(parsed, 'orgId') ?? write.orgId))
  const decision = trim(String(get(parsed, 'decision') ?? ''))
  const taskId = trim(String(get(parsed, 'taskId') ?? write.targetId))
  const timezone = trim(String(get(parsed, 'timezone') ?? ''))
  const kind = trim(String(get(parsed, 'kind') ?? 'startTheDay'))
  const rawDate = get(parsed, 'date')
  const date = typeof rawDate === 'string' && trim(rawDate) !== '' ? trim(rawDate) : undefined
  if (orgId === '' || decision === '' || taskId === '' || timezone === '' || kind === '') return null
  return date === undefined
    ? { orgId, decision, taskId, timezone, kind }
    : { orgId, decision, taskId, timezone, kind, date }
}

/**
 * One Review Decision. The action stays `catchUp` (Start the day's code alias) so writes queued
 * before Review still drain; `kind` defaults to Start the day. Each decision is its own write,
 * sent in order: a Keep after a Today must not drop Today's date move. A refused one stops
 * painting, so the Task shows what the server has.
 */
export const catchUp = defineKind({
  action: 'catchUp',
  targetKind: 'task',
  intent: 'catchUp',
  idRefs: ['taskId'],

  commit: (ctx, intent) => {
    const rawTaskId = trim(intent.taskId)
    const timezone = trim(intent.timezone)
    const decision = parseReviewDecision(intent.decision)
    const kind: ReviewKind | undefined = intent.kind === undefined ? undefined : parseReviewKind(intent.kind)
    if (ctx.userId === '' || ctx.orgId === '' || rawTaskId === '' || timezone === '' || !decision) {
      return { ok: false, reason: 'forbidden' }
    }
    if (intent.kind !== undefined && !kind) return { ok: false, reason: 'forbidden' }
    const targetId = trim(get(occurrenceWriteArgs(rawTaskId), 'baseTaskId'))
    if (targetId === '') return { ok: false, reason: 'forbidden' }

    const body = ctx.paintedTask(targetId)
    const dueTime = get(body, 'dueTime')
    const endTime = get(body, 'endTime')
    let dueTimePatch: { dueTime: number | null; endTime?: number | null } | undefined
    if (decision === REVIEW_DECISION.today && typeof intent.startOfTodayMs === 'number') {
      dueTimePatch = { dueTime: intent.startOfTodayMs }
    } else if (includes(REVIEW_DATE_MOVE_DECISIONS, decision)) {
      try {
        dueTimePatch = reviewDateMovePatch(
          {
            dueTime: typeof dueTime === 'number' ? dueTime : undefined,
            endTime: typeof endTime === 'number' ? endTime : undefined,
          },
          decision,
          { nowMs: ctx.now, tz: timezone, date: intent.date },
        )
      } catch {
        return { ok: false, reason: 'forbidden' }
      }
    }
    // `prior` is what the Task showed before this decision. Nothing reads it now that a refused
    // decision stops painting; it stays so the payload phones store keeps its shape.
    const prior = assign(
      { status: get(body, 'status') ?? TaskStatus.active, completedAt: get(body, 'completedAt') ?? null },
      typeof dueTime === 'number' ? { dueTime } : {},
      typeof endTime === 'number' ? { endTime } : {},
    )

    ctx.put({
      id: `pending:catchUp:${targetId}:${ctx.now}`,
      targetKind: 'task',
      targetId,
      action: 'catchUp',
      payload: defined({
        orgId: ctx.orgId,
        decision: trim(String(intent.decision)),
        kind,
        date: intent.date,
        taskId: rawTaskId,
        timezone,
        dueTime: dueTimePatch?.dueTime,
        endTime: dueTimePatch?.endTime,
        prior,
      }),
    })
    return { ok: true }
  },

  intentOf: (write) => {
    const args = decode(write)
    if (!args) return null
    return defined({
      type: 'catchUp' as const,
      taskId: args.taskId,
      decision: args.decision,
      timezone: args.timezone,
      kind: args.kind as ReviewKind,
      date: args.date,
    })
  },

  paint: (row, write) => {
    if (write.status === 'refused') return row
    const parsed = parsedPayload(write)
    const decision = parseReviewDecision(get(parsed, 'decision'))
    if (!decision) return row
    const statusPatch = statusPatchFor(decision, write.createdAt)
    if (statusPatch) return assign({}, row, statusPatch)
    // Only a decision that moved the date stored one.
    const dueTime = get(parsed, 'dueTime')
    if (typeof dueTime !== 'number' && dueTime !== null) return row
    const endTime = get(parsed, 'endTime')
    return assign({}, row, { dueTime }, endTime !== undefined ? { endTime } : {})
  },

  decode,
  send: (server, args) => server.applyCatchUp(args),
})
