import { get } from 'lodash'
import { TaskStatus } from './closedVocabulary'
import type { Task } from './task'

export const SERIES_SLOT_MS_MODE = {
  materialized: 'materialized',
  ownership: 'ownership',
} as const

export type SeriesSlotMsMode = (typeof SERIES_SLOT_MS_MODE)[keyof typeof SERIES_SLOT_MS_MODE]

export type SeriesSlotMsTask = Pick<
  Task,
  'id' | 'dueTime' | 'originalOccurrenceDueTime' | 'recurrence' | 'status' | 'completedAt'
>

const isSeriesHead = (task: SeriesSlotMsTask): boolean => {
  const id = get(task, 'id')
  const rootId = get(task, ['recurrence', 'rootTaskId']) ?? id
  return id === rootId
}

const dueTimeMs = (task: SeriesSlotMsTask): number | undefined => {
  const dueTime = get(task, 'dueTime')
  return typeof dueTime === 'number' ? dueTime : undefined
}

const memberOccurrenceSlot = (task: SeriesSlotMsTask): number | undefined => {
  const originalOccurrenceDueTime = get(task, 'originalOccurrenceDueTime')
  if (typeof originalOccurrenceDueTime === 'number') return originalOccurrenceDueTime
  return dueTimeMs(task)
}

const materializedSlotMs = (task: SeriesSlotMsTask): number | undefined => {
  if (isSeriesHead(task)) {
    if (get(task, 'status') !== TaskStatus.completed) return undefined
    return dueTimeMs(task)
  }
  return memberOccurrenceSlot(task)
}

export function seriesSlotMs(task: SeriesSlotMsTask, mode: SeriesSlotMsMode): number | undefined {
  const materialized = materializedSlotMs(task)
  if (mode === SERIES_SLOT_MS_MODE.materialized) return materialized
  if (typeof materialized === 'number') return materialized
  if (!isSeriesHead(task)) return undefined
  return dueTimeMs(task)
}
