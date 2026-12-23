import { slotTimelineForWindow, TRAILING_NEXT_WINDOW_MS } from '@karine/recurrence'
import { SLOT_OUTCOME } from '@karine/types/series'
import { get, map } from 'lodash'
import { describe, expect, it } from 'vitest'
import { assertSlotCompletable, enumerateSlots, isSlotOpenForCheckIn } from './slotTimeline'
import type { ConvexTaskDoc } from './taskDoc'

const timezone = 'UTC'

const dailyHead = (overrides: Partial<ConvexTaskDoc> = {}): ConvexTaskDoc => ({
  _id: 'habit_root',
  title: 'Series',
  status: 'active',
  priority: 'Neutral',
  ownerId: 'user_1',
  teamId: 'team_1',
  dueTime: Date.UTC(2026, 2, 13),
  tracking: { trackingIntervals: [{ startAt: Date.UTC(2026, 2, 15) }] },
  recurrence: {
    rrule: 'FREQ=DAILY',
    timezone,
    isActive: true,
    rootTaskId: 'habit_root',
  },
  ...overrides,
})

describe('trailing-next slot window', () => {
  it('is eight days in milliseconds', () => {
    expect(TRAILING_NEXT_WINDOW_MS).toBe(8 * 86_400_000)
  })

  it('closes an hourly Slot at the next scheduled start', () => {
    const slot9 = Date.UTC(2026, 2, 12, 9)
    const slot10 = Date.UTC(2026, 2, 12, 10)
    const recurrence = {
      rrule: 'FREQ=HOURLY;INTERVAL=1',
      timezone,
      isActive: true,
      rootTaskId: 'habit_root',
    }

    expect(isSlotOpenForCheckIn(slot9, recurrence, slot10 - 1, slot9)).toBe(true)
    expect(isSlotOpenForCheckIn(slot9, recurrence, slot10, slot9)).toBe(false)
  })
})

describe('enumerateSlots via slotTimelineForWindow', () => {
  it('classifies a daily UTC Series as a Missed Occurrence plus pending current open slot', () => {
    const mar15Utc = Date.UTC(2026, 2, 15)
    const mar16Utc = Date.UTC(2026, 2, 16)
    const nowMs = Date.UTC(2026, 2, 16, 12)
    const windowStart = Date.UTC(2026, 2, 14)
    const windowEnd = Date.UTC(2026, 2, 17)
    const headTask = dailyHead()
    const recurrence = get(headTask, 'recurrence')!

    const timeline = slotTimelineForWindow({
      recurrence,
      templateDueTime: get(headTask, 'dueTime')!,
      windowStart,
      windowEnd,
      nowMs,
      head: {
        recurrence,
        tracking: get(headTask, 'tracking'),
      },
    })

    const slots = enumerateSlots({
      headTask,
      seriesTasks: [headTask],
      habit: get(headTask, 'tracking')!,
      windowStart,
      windowEnd,
      nowMs,
    })

    expect(map(slots, (slot) => ({ slot: get(slot, 'occurrenceDueTime'), outcome: get(slot, 'outcome') }))).toEqual(
      get(timeline, 'slots'),
    )
    expect(get(timeline, 'slots')).toEqual([
      { slot: mar15Utc, outcome: SLOT_OUTCOME.missed },
      { slot: mar16Utc, outcome: SLOT_OUTCOME.pending },
    ])
  })
})

describe('assertSlotCompletable', () => {
  it('uses injected nowMs for the completion window, not wall clock', () => {
    const headTask = dailyHead()
    const slotMs = Date.UTC(2026, 2, 16)
    const beforeWindow = Date.UTC(2026, 2, 15, 12)
    const insideWindow = Date.UTC(2026, 2, 16, 12)

    expect(() =>
      assertSlotCompletable({
        headTask,
        seriesTasks: [headTask],
        occurrenceDueTime: slotMs,
        nowMs: beforeWindow,
      }),
    ).toThrow('Habit slot completion window has not started')

    expect(() =>
      assertSlotCompletable({
        headTask,
        seriesTasks: [headTask],
        occurrenceDueTime: slotMs,
        nowMs: insideWindow,
      }),
    ).not.toThrow()
  })
})
