import { get } from 'lodash'
import { parseClosed } from './closedVocabulary'
import { seriesState } from './recurrence'
import type { Task } from './task'
import { parseOccurrenceIdentity } from './virtualOccurrence'

export const CATCH_UP_DECISION = {
  do: 'do',
  delay: 'delay',
  done: 'done',
  archive: 'archive',
} as const

export type CatchUpDecision = (typeof CATCH_UP_DECISION)[keyof typeof CATCH_UP_DECISION]

export function parseCatchUpDecision(raw: unknown): CatchUpDecision | undefined {
  return parseClosed(CATCH_UP_DECISION, raw)
}

/** `keep` is the Review Decision that drops a card for the session without a Task change. */
export const CATCH_UP_ATTENTION_REASON = {
  do: CATCH_UP_DECISION.do,
  delay: CATCH_UP_DECISION.delay,
  keep: 'keep',
} as const

export type CatchUpAttentionReason = (typeof CATCH_UP_ATTENTION_REASON)[keyof typeof CATCH_UP_ATTENTION_REASON]

export function parseCatchUpAttentionReason(raw: unknown): CatchUpAttentionReason | undefined {
  return parseClosed(CATCH_UP_ATTENTION_REASON, raw)
}

export const CATCH_UP_ATTENTION_TARGET_KIND = {
  task: 'task',
  series: 'series',
} as const

export type CatchUpAttentionTargetKind =
  (typeof CATCH_UP_ATTENTION_TARGET_KIND)[keyof typeof CATCH_UP_ATTENTION_TARGET_KIND]

export function parseCatchUpAttentionTargetKind(raw: unknown): CatchUpAttentionTargetKind | undefined {
  return parseClosed(CATCH_UP_ATTENTION_TARGET_KIND, raw)
}

export type CatchUpAttentionTarget = {
  attentionTargetKind: CatchUpAttentionTargetKind
  attentionTargetId: string
}

function resolveCatchUpAttentionTarget(
  task: Pick<Task, 'id' | 'recurrence' | 'externalSource'>,
): CatchUpAttentionTarget {
  const id = get(task, 'id')
  const identity = parseOccurrenceIdentity(id)

  if (get(identity, 'kind') === 'virtual' && get(seriesState(task), 'karineOwned')) {
    const rootTaskId = get(task, ['recurrence', 'rootTaskId'])
    return {
      attentionTargetKind: CATCH_UP_ATTENTION_TARGET_KIND.series,
      attentionTargetId: rootTaskId || get(identity, 'seriesRootId', id),
    }
  }

  return {
    attentionTargetKind: CATCH_UP_ATTENTION_TARGET_KIND.task,
    attentionTargetId: id,
  }
}

export function catchUpAttentionHiddenKey(target: CatchUpAttentionTarget): string {
  return `${get(target, 'attentionTargetKind')}:${get(target, 'attentionTargetId')}`
}

export function catchUpAttentionForTask(task: Pick<Task, 'id' | 'recurrence' | 'externalSource'>): {
  target: CatchUpAttentionTarget
  hiddenKey: string
} {
  const target = resolveCatchUpAttentionTarget(task)
  return {
    target,
    hiddenKey: catchUpAttentionHiddenKey(target),
  }
}

export function catchUpAttentionWriteFromDecision(decision: CatchUpDecision): CatchUpAttentionReason | undefined {
  if (decision === CATCH_UP_DECISION.do || decision === CATCH_UP_DECISION.delay) {
    return decision
  }
  return undefined
}
