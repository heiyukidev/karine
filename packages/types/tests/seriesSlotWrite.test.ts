import { describe, expect, it } from 'vitest'
import { ExternalTaskSourceKind, type Task } from '../index'
import { classifySeriesSlotWrite, SERIES_ADVANCE, SERIES_SLOT_WRITE } from '../series'

type SeriesHead = Pick<Task, 'recurrence' | 'externalSource' | 'dueTime'>

const liveHeadDueTime = 1_700_000_000_000
const otherSlotMs = 1_800_000_000_000

const karineActiveHead: SeriesHead = {
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
  dueTime: liveHeadDueTime,
}

const recurrenceOffHead: SeriesHead = {
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
  dueTime: liveHeadDueTime,
}

const cappedSeriesHead: SeriesHead = {
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, endAt: 1_000_000 },
  dueTime: liveHeadDueTime,
}

const googleOnHead: SeriesHead = {
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
  externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
  dueTime: liveHeadDueTime,
}

describe('classifySeriesSlotWrite', () => {
  it('does not classify a write as a Series Slot write when Recurrence is off', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'update',
        thisAndFollowing: true,
        head: recurrenceOffHead,
        slotMs: liveHeadDueTime,
      }),
    ).toBeUndefined()
    expect(
      classifySeriesSlotWrite({
        action: 'complete',
        head: recurrenceOffHead,
        slotMs: liveHeadDueTime,
      }),
    ).toBeUndefined()
    expect(
      classifySeriesSlotWrite({
        action: 'archive',
        head: recurrenceOffHead,
        slotMs: liveHeadDueTime,
      }),
    ).toBeUndefined()
  })

  it('does not classify a write as a Series Slot write when Recurrence endAt is before nowMs', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'update',
        thisAndFollowing: true,
        head: cappedSeriesHead,
        slotMs: liveHeadDueTime,
        nowMs: 1_000_001,
      }),
    ).toBeUndefined()
  })

  it('classifies this-and-following Update as Split with stay when Recurrence is on', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'update',
        thisAndFollowing: true,
        head: karineActiveHead,
        slotMs: liveHeadDueTime,
      }),
    ).toEqual({ slotAction: SERIES_SLOT_WRITE.split, seriesAdvance: SERIES_ADVANCE.stay })
  })

  it('classifies this-occurrence Update as Detach with stay when Recurrence is on', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'update',
        thisAndFollowing: false,
        head: karineActiveHead,
        slotMs: otherSlotMs,
      }),
    ).toEqual({ slotAction: SERIES_SLOT_WRITE.detach, seriesAdvance: SERIES_ADVANCE.stay })
  })

  it('classifies Complete of the live-head Slot as Materialize with Peel when Recurrence is on', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'complete',
        head: karineActiveHead,
        slotMs: liveHeadDueTime,
      }),
    ).toEqual({ slotAction: SERIES_SLOT_WRITE.materialize, seriesAdvance: SERIES_ADVANCE.peel })
  })

  it('classifies Complete of a Google Event live-head Slot as Materialize with Peel', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'complete',
        head: googleOnHead,
        slotMs: liveHeadDueTime,
      }),
    ).toEqual({ slotAction: SERIES_SLOT_WRITE.materialize, seriesAdvance: SERIES_ADVANCE.peel })
  })

  it('classifies Complete of a non-live-head Slot as Materialize with stay when Recurrence is on', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'complete',
        head: karineActiveHead,
        slotMs: otherSlotMs,
      }),
    ).toEqual({ slotAction: SERIES_SLOT_WRITE.materialize, seriesAdvance: SERIES_ADVANCE.stay })
  })

  it('classifies Archive of the Karine-active live-head Slot as Materialize with Peel', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'archive',
        head: karineActiveHead,
        slotMs: liveHeadDueTime,
      }),
    ).toEqual({ slotAction: SERIES_SLOT_WRITE.materialize, seriesAdvance: SERIES_ADVANCE.peel })
  })

  it('classifies Archive of a non-live-head Slot as Materialize with stay when Recurrence is on', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'archive',
        head: karineActiveHead,
        slotMs: otherSlotMs,
      }),
    ).toEqual({ slotAction: SERIES_SLOT_WRITE.materialize, seriesAdvance: SERIES_ADVANCE.stay })
  })

  it('does not classify Archive of a Google Event live-head Slot as a Series Slot write', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'archive',
        head: googleOnHead,
        slotMs: liveHeadDueTime,
      }),
    ).toBeUndefined()
  })

  it('classifies Complete as Materialize with Peel when liveHeadSlotMs matches the Slot even if dueTime differs', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'complete',
        head: { ...karineActiveHead, dueTime: otherSlotMs },
        slotMs: liveHeadDueTime,
        liveHeadSlotMs: liveHeadDueTime,
      }),
    ).toEqual({ slotAction: SERIES_SLOT_WRITE.materialize, seriesAdvance: SERIES_ADVANCE.peel })
  })

  it('classifies Complete as Materialize with stay when liveHeadSlotMs is a different Slot even if dueTime matches', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'complete',
        head: karineActiveHead,
        slotMs: liveHeadDueTime,
        liveHeadSlotMs: otherSlotMs,
      }),
    ).toEqual({ slotAction: SERIES_SLOT_WRITE.materialize, seriesAdvance: SERIES_ADVANCE.stay })
  })

  it('classifies Archive of a Karine-active Series as Materialize with Peel from liveHeadSlotMs not dueTime', () => {
    expect(
      classifySeriesSlotWrite({
        action: 'archive',
        head: { ...karineActiveHead, dueTime: otherSlotMs },
        slotMs: liveHeadDueTime,
        liveHeadSlotMs: liveHeadDueTime,
      }),
    ).toEqual({ slotAction: SERIES_SLOT_WRITE.materialize, seriesAdvance: SERIES_ADVANCE.peel })
    expect(
      classifySeriesSlotWrite({
        action: 'archive',
        head: karineActiveHead,
        slotMs: liveHeadDueTime,
        liveHeadSlotMs: otherSlotMs,
      }),
    ).toEqual({ slotAction: SERIES_SLOT_WRITE.materialize, seriesAdvance: SERIES_ADVANCE.stay })
  })
})
