import { SERIES_SLOT_MS_MODE, seriesSlotMs } from '@karine/types/series'
import { describe, expect, it } from 'vitest'
import { fromConvexTask } from './taskDoc'
import { seriesMutationSlot, seriesTasksByMaterializedSlot, slotStillOwnedBySeries } from './seriesSlotMaps'

const DUE_TIME_MS = 500
const ORIGINAL_OCCURRENCE_MS = 400

const liveHead = {
  _id: 'root',
  status: 'active' as const,
  ownerId: 'u',
  teamId: 't',
  dueTime: DUE_TIME_MS,
  recurrence: { rootTaskId: 'root', rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
}

const completedHead = {
  _id: 'root',
  status: 'completed' as const,
  ownerId: 'u',
  teamId: 't',
  dueTime: DUE_TIME_MS,
  originalOccurrenceDueTime: ORIGINAL_OCCURRENCE_MS,
  recurrence: { rootTaskId: 'root', rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
}

const materializedMember = {
  _id: 'm1',
  status: 'completed' as const,
  ownerId: 'u',
  teamId: 't',
  dueTime: DUE_TIME_MS,
  originalOccurrenceDueTime: ORIGINAL_OCCURRENCE_MS,
  recurrence: {
    rootTaskId: 'root',
    previousTaskId: 'root',
    rrule: 'FREQ=DAILY',
    timezone: 'UTC',
    isActive: false,
  },
}

const memberDueTimeOnly = {
  _id: 'm2',
  status: 'active' as const,
  ownerId: 'u',
  teamId: 't',
  dueTime: DUE_TIME_MS,
  recurrence: { rootTaskId: 'root', previousTaskId: 'root', rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
}

describe('seriesMutationSlot', () => {
  it('occupies dueTime for a live uncompleted Series head (ownership)', () => {
    expect(seriesMutationSlot(liveHead)).toBe(DUE_TIME_MS)
  })

  it('occupies dueTime for a completed Series head', () => {
    expect(seriesMutationSlot(completedHead)).toBe(DUE_TIME_MS)
  })

  it('occupies originalOccurrenceDueTime for a materialized member', () => {
    expect(seriesMutationSlot(materializedMember)).toBe(ORIGINAL_OCCURRENCE_MS)
  })

  it('occupies dueTime for a member with no originalOccurrenceDueTime', () => {
    expect(seriesMutationSlot(memberDueTimeOnly)).toBe(DUE_TIME_MS)
  })

  it('matches seriesSlotMs ownership mode', () => {
    expect(seriesMutationSlot(liveHead)).toBe(seriesSlotMs(fromConvexTask(liveHead), SERIES_SLOT_MS_MODE.ownership))
    expect(seriesMutationSlot(materializedMember)).toBe(
      seriesSlotMs(fromConvexTask(materializedMember), SERIES_SLOT_MS_MODE.ownership),
    )
  })
})

describe('seriesTasksByMaterializedSlot', () => {
  it('indexes a live Series root by dueTime because it has no materialized Slot', () => {
    const bySlot = seriesTasksByMaterializedSlot([liveHead, materializedMember])
    expect(bySlot.get(DUE_TIME_MS)?.[0]?._id).toBe('root')
    expect(bySlot.get(ORIGINAL_OCCURRENCE_MS)?.[0]?._id).toBe('m1')
  })
})

describe('slotStillOwnedBySeries', () => {
  it('returns false when the excluded task was the only owner of the slot', () => {
    expect(
      slotStillOwnedBySeries(
        [
          liveHead,
          {
            _id: 'c1',
            status: 'completed',
            ownerId: 'u',
            teamId: 't',
            dueTime: 100,
            originalOccurrenceDueTime: 99,
            recurrence: {
              rootTaskId: 'root',
              previousTaskId: 'root',
              rrule: 'FREQ=DAILY',
              timezone: 'UTC',
              isActive: false,
            },
          },
        ],
        'root',
        99,
        'c1',
      ),
    ).toBe(false)
  })

  it('does not treat a live Series head as a materialized owner of dueTime', () => {
    expect(slotStillOwnedBySeries([liveHead], 'root', DUE_TIME_MS)).toBe(false)
  })
})
