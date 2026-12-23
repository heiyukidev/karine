import { assign, forEach } from 'lodash'
import { describe, expect, it } from 'vitest'
import { TaskStatus } from '../index'
import { materializedOccurrenceSlot, SERIES_SLOT_MS_MODE, seriesSlotMs, type RecurrenceConfig } from '../series'

const DUE_TIME_MS = 500
const ORIGINAL_OCCURRENCE_MS = 400

const seriesRecurrence = (overrides?: Partial<RecurrenceConfig>): RecurrenceConfig =>
  assign({ rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true } satisfies RecurrenceConfig, overrides)

const completedHead = {
  id: 'root',
  dueTime: DUE_TIME_MS,
  originalOccurrenceDueTime: ORIGINAL_OCCURRENCE_MS,
  recurrence: seriesRecurrence({ rootTaskId: 'root' }),
  status: TaskStatus.completed,
}

const liveUncompletedHead = {
  id: 'root',
  dueTime: DUE_TIME_MS,
  originalOccurrenceDueTime: ORIGINAL_OCCURRENCE_MS,
  recurrence: seriesRecurrence({ rootTaskId: 'root' }),
  status: TaskStatus.active,
}

const materializedMember = {
  id: 'member',
  dueTime: DUE_TIME_MS,
  originalOccurrenceDueTime: ORIGINAL_OCCURRENCE_MS,
  recurrence: seriesRecurrence({ rootTaskId: 'root' }),
  status: TaskStatus.completed,
}

const memberDueTimeOnly = {
  id: 'member',
  dueTime: DUE_TIME_MS,
  recurrence: seriesRecurrence({ rootTaskId: 'root' }),
  status: TaskStatus.active,
}

describe('seriesSlotMs', () => {
  it('occupies dueTime for a completed Series head in both modes', () => {
    expect(seriesSlotMs(completedHead, SERIES_SLOT_MS_MODE.materialized)).toBe(DUE_TIME_MS)
    expect(seriesSlotMs(completedHead, SERIES_SLOT_MS_MODE.ownership)).toBe(DUE_TIME_MS)
  })

  it('occupies dueTime for a live uncompleted Series head only in ownership mode', () => {
    expect(seriesSlotMs(liveUncompletedHead, SERIES_SLOT_MS_MODE.materialized)).toBeUndefined()
    expect(seriesSlotMs(liveUncompletedHead, SERIES_SLOT_MS_MODE.ownership)).toBe(DUE_TIME_MS)
  })

  it('occupies originalOccurrenceDueTime for a materialized member', () => {
    expect(seriesSlotMs(materializedMember, SERIES_SLOT_MS_MODE.materialized)).toBe(ORIGINAL_OCCURRENCE_MS)
    expect(seriesSlotMs(materializedMember, SERIES_SLOT_MS_MODE.ownership)).toBe(ORIGINAL_OCCURRENCE_MS)
  })

  it('occupies dueTime for a member with no originalOccurrenceDueTime', () => {
    expect(seriesSlotMs(memberDueTimeOnly, SERIES_SLOT_MS_MODE.materialized)).toBe(DUE_TIME_MS)
    expect(seriesSlotMs(memberDueTimeOnly, SERIES_SLOT_MS_MODE.ownership)).toBe(DUE_TIME_MS)
  })

  it('matches former materializedOccurrenceSlot in materialized mode', () => {
    forEach([completedHead, liveUncompletedHead, materializedMember, memberDueTimeOnly], (task) => {
      expect(seriesSlotMs(task, SERIES_SLOT_MS_MODE.materialized)).toBe(materializedOccurrenceSlot(task))
    })
  })
})
