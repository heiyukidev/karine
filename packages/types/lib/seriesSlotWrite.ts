import { get } from 'lodash'
import { SERIES_KIND, seriesState } from './recurrence'
import type { Task } from './task'

export const SERIES_SLOT_WRITE = {
  materialize: 'materialize',
  detach: 'detach',
  split: 'split',
} as const
export type SeriesSlotWrite = (typeof SERIES_SLOT_WRITE)[keyof typeof SERIES_SLOT_WRITE]

export const SERIES_ADVANCE = {
  peel: 'peel',
  stay: 'stay',
} as const
export type SeriesAdvance = (typeof SERIES_ADVANCE)[keyof typeof SERIES_ADVANCE]

export type SeriesSlotWriteAction = 'complete' | 'archive' | 'update'

export function classifySeriesSlotWrite(facts: {
  action: SeriesSlotWriteAction
  thisAndFollowing?: boolean
  head: Pick<Task, 'recurrence' | 'externalSource' | 'dueTime'>
  slotMs: number
  nowMs?: number
  liveHeadSlotMs?: number
}): { slotAction: SeriesSlotWrite; seriesAdvance: SeriesAdvance } | undefined {
  const head = get(facts, 'head')
  const state = seriesState(head, get(facts, 'nowMs'))
  if (!get(state, 'recurrenceOn')) return undefined
  if (get(facts, 'action') === 'update') {
    return {
      slotAction: get(facts, 'thisAndFollowing') === true ? SERIES_SLOT_WRITE.split : SERIES_SLOT_WRITE.detach,
      seriesAdvance: SERIES_ADVANCE.stay,
    }
  }
  const slotMs = get(facts, 'slotMs')
  const liveHeadSlotMs = get(facts, 'liveHeadSlotMs', get(head, 'dueTime'))
  if (get(facts, 'action') === 'complete' && Number.isFinite(slotMs)) {
    return {
      slotAction: SERIES_SLOT_WRITE.materialize,
      seriesAdvance: slotMs === liveHeadSlotMs ? SERIES_ADVANCE.peel : SERIES_ADVANCE.stay,
    }
  }
  if (get(facts, 'action') === 'archive' && Number.isFinite(slotMs)) {
    if (slotMs === liveHeadSlotMs && get(state, 'kind') === SERIES_KIND.karineActive) {
      return {
        slotAction: SERIES_SLOT_WRITE.materialize,
        seriesAdvance: SERIES_ADVANCE.peel,
      }
    }
    if (slotMs !== liveHeadSlotMs) {
      return {
        slotAction: SERIES_SLOT_WRITE.materialize,
        seriesAdvance: SERIES_ADVANCE.stay,
      }
    }
  }
  return undefined
}
