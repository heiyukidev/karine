import { assign, cloneDeep, isNull, pick } from 'lodash'
import { CATCH_UP_DECISION, type CatchUpDecision } from '@karine/types/catch-up'

export type CatchUpBounds = {
  startOfToday: number
  startOfTomorrow: number
}

export type CatchUpHabitCandidate = {
  kind: 'habit'
  count: number
  target: number
}

export type CatchUpHabitPhase = 'active' | 'ended' | 'archived'

export type CatchUpTaskLink = {
  habitId: string
  counting: boolean
  habitPhase: CatchUpHabitPhase
  habitName: string
  count: number
  target: number
}

export type CatchUpTaskCandidate = {
  kind: 'task'
  taskId: string
  dueMs: number | null
  link: CatchUpTaskLink | null
}

export type CatchUpCandidate = CatchUpHabitCandidate | CatchUpTaskCandidate

export type CatchUpBucket = 'overdue' | 'dueToday'

export type CatchUpCard = {
  kind: 'task'
  taskId: string
  bucket: CatchUpBucket
}

const bucketForDue = (dueMs: number, bounds: CatchUpBounds): CatchUpBucket | null => {
  if (dueMs < bounds.startOfToday) return 'overdue'
  if (dueMs < bounds.startOfTomorrow) return 'dueToday'
  return null
}

const cardForTask = (task: CatchUpTaskCandidate, bounds: CatchUpBounds): CatchUpCard | null => {
  if (isNull(task.dueMs)) return null
  const bucket = bucketForDue(task.dueMs, bounds)
  if (isNull(bucket)) return null
  return assign({}, pick(task, ['kind', 'taskId']), { bucket })
}

export const catchUpCard = (candidate: CatchUpCandidate, bounds: CatchUpBounds): CatchUpCard | null => {
  const snapshot = cloneDeep(candidate)
  switch (snapshot.kind) {
    case 'habit':
      return null
    case 'task':
      return cardForTask(snapshot, bounds)
    default: {
      const unreachable: never = snapshot
      return unreachable
    }
  }
}

export const catchUpDecisionWritesCheck = (decision: CatchUpDecision): boolean => decision === CATCH_UP_DECISION.done
