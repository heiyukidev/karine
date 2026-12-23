import { assign, get, map } from 'lodash'
import { describe, expect, it } from 'vitest'
import { ExternalTaskSourceKind, type Task } from '../index'
import {
  SERIES_KIND,
  addExceptionOccurrence,
  hasExceptionOccurrence,
  normalizeExceptionOccurrences,
  removeExceptionOccurrence,
  seriesState,
  type RecurrenceConfig,
} from '../series'

type RecurrenceOwnershipTask = Pick<Task, 'recurrence' | 'externalSource'>

const karineRecurrence: RecurrenceConfig = {
  rrule: 'FREQ=DAILY',
  timezone: 'America/New_York',
  isActive: true,
}

describe('seriesState kind', () => {
  it('classifies a Karine-owned Recurrence on Series as karine-active', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
        }),
        'kind',
      ),
    ).toBe(SERIES_KIND.karineActive)
  })

  it('classifies a Paused Series as karine-paused', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
        }),
        'kind',
      ),
    ).toBe(SERIES_KIND.karinePaused)
  })

  it('classifies a Google Event with Recurrence on as google-on', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
          externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
        }),
        'kind',
      ),
    ).toBe(SERIES_KIND.googleOn)
  })

  it('classifies a Google Event with Recurrence off as google-off', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
          externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
        }),
        'kind',
      ),
    ).toBe(SERIES_KIND.googleOff)
  })

  it('classifies missing or empty Recurrence rrule as none', () => {
    const tasks = [
      {},
      { recurrence: undefined },
      { recurrence: { timezone: 'UTC', isActive: true } },
      { recurrence: { rrule: '', timezone: 'UTC', isActive: true } },
    ] as RecurrenceOwnershipTask[]
    expect(map(tasks, (task) => get(seriesState(task), 'kind'))).toEqual([
      SERIES_KIND.none,
      SERIES_KIND.none,
      SERIES_KIND.none,
      SERIES_KIND.none,
    ])
  })

  it('classifies omitted Recurrence isActive as karine-active', () => {
    const tasks = [
      { recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC' } },
      { recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: undefined } },
    ] as RecurrenceOwnershipTask[]
    expect(map(tasks, (task) => get(seriesState(task), 'kind'))).toEqual([
      SERIES_KIND.karineActive,
      SERIES_KIND.karineActive,
    ])
  })

  it('stays karine-active for a capped Series whose Recurrence endAt is in the past', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, endAt: 1 },
        }),
        'kind',
      ),
    ).toBe(SERIES_KIND.karineActive)
  })

  it('classifies a Task-shaped object with full RecurrenceConfig as karine-active', () => {
    const task: RecurrenceOwnershipTask = {
      recurrence: karineRecurrence,
    }
    expect(get(seriesState(task), 'kind')).toBe(SERIES_KIND.karineActive)
  })

  it('classifies a Task-shaped Paused Series with full RecurrenceConfig as karine-paused', () => {
    const task: RecurrenceOwnershipTask = {
      recurrence: assign({}, karineRecurrence, { isActive: false }),
    }
    expect(get(seriesState(task), 'kind')).toBe(SERIES_KIND.karinePaused)
  })

  it('classifies a Google Event Series identified by ExternalTaskSourceKind.GoogleEvent as google-on', () => {
    expect(
      get(
        seriesState({
          recurrence: karineRecurrence,
          externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
        }),
        'kind',
      ),
    ).toBe(SERIES_KIND.googleOn)
  })

  it('classifies a paused Google Event Series identified by ExternalTaskSourceKind.GoogleEvent as google-off', () => {
    expect(
      get(
        seriesState({
          recurrence: assign({}, karineRecurrence, { isActive: false }),
          externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
        }),
        'kind',
      ),
    ).toBe(SERIES_KIND.googleOff)
  })
})

describe('seriesState karineOwned', () => {
  it('is true for an active Karine-owned Series and a Paused Series', () => {
    const tasks: RecurrenceOwnershipTask[] = [
      {
        recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
      },
      {
        recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
      },
    ]
    expect(map(tasks, (task) => get(seriesState(task), 'karineOwned'))).toEqual([true, true])
  })

  it('is false for a Google Event Series and for a Task with no Recurrence', () => {
    const tasks: RecurrenceOwnershipTask[] = [
      {
        recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
        externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
      },
      {},
    ]
    expect(map(tasks, (task) => get(seriesState(task), 'karineOwned'))).toEqual([false, false])
  })
})

describe('seriesState Recurrence on', () => {
  it('is Recurrence on for a Karine-owned Series with Recurrence on', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
        }),
        'recurrenceOn',
      ),
    ).toBe(true)
  })

  it('is Recurrence off for a Paused Series', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
        }),
        'recurrenceOn',
      ),
    ).toBe(false)
  })

  it('is Recurrence on for a Google Event with Recurrence on', () => {
    const task: RecurrenceOwnershipTask = {
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
      externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
    }
    expect(get(seriesState(task), 'recurrenceOn')).toBe(true)
  })

  it('is Recurrence off for a Google Event that is paused', () => {
    const task: RecurrenceOwnershipTask = {
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
      externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
    }
    expect(get(seriesState(task), 'recurrenceOn')).toBe(false)
  })

  it('is Recurrence on when Recurrence isActive is omitted or undefined', () => {
    const tasks = [
      { recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC' } },
      { recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: undefined } },
    ] as RecurrenceOwnershipTask[]
    expect(map(tasks, (task) => get(seriesState(task), 'recurrenceOn'))).toEqual([true, true])
  })

  it('is Recurrence off when Recurrence rrule is missing or empty', () => {
    const tasks = [
      { recurrence: { timezone: 'UTC', isActive: true } },
      { recurrence: { rrule: '', timezone: 'UTC', isActive: true } },
    ] as RecurrenceOwnershipTask[]
    expect(map(tasks, (task) => get(seriesState(task), 'recurrenceOn'))).toEqual([false, false])
  })

  it('is Recurrence on even if endAt is in the past when nowMs is omitted', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, endAt: 1 },
        }),
        'recurrenceOn',
      ),
    ).toBe(true)
  })

  it('is Recurrence-on on or before Recurrence endAt and off after when nowMs is passed', () => {
    const task = {
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, endAt: 1_000_000 },
    }
    expect(map([1_000_001, 1_000_000, 999_999], (nowMs) => get(seriesState(task, nowMs), 'recurrenceOn'))).toEqual([
      false,
      true,
      true,
    ])
  })

  it('is Recurrence-on for a capped Series when nowMs is omitted', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, endAt: 1_000_000 },
        }),
        'recurrenceOn',
      ),
    ).toBe(true)
  })

  it('is Recurrence-off for a Paused Series even when nowMs is before Recurrence endAt', () => {
    const task = {
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false, endAt: 1_000_000 },
    }
    expect(get(seriesState(task, 999_999), 'kind')).toBe(SERIES_KIND.karinePaused)
    expect(get(seriesState(task, 999_999), 'recurrenceOn')).toBe(false)
  })

  it('honors Recurrence endAt on a Google Event Series and is not a Karine Series', () => {
    const task: RecurrenceOwnershipTask = {
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, endAt: 1_000_000 },
      externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
    }
    expect(get(seriesState(task), 'kind')).toBe(SERIES_KIND.googleOn)
    expect(map([1_000_001, 1_000_000], (nowMs) => get(seriesState(task, nowMs), 'recurrenceOn'))).toEqual([false, true])
    expect(get(seriesState(task), 'karineOwned')).toBe(false)
    expect(get(seriesState(task), 'kind') === SERIES_KIND.karineActive).toBe(false)
  })
})

describe('Recurrence state family', () => {
  it('treats a Karine-active Series as Recurrence on, Karine Series, and not a Paused Series', () => {
    const task: RecurrenceOwnershipTask = {
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
    }
    const state = seriesState(task)
    expect(get(state, 'kind')).toBe(SERIES_KIND.karineActive)
    expect(get(state, 'karineOwned')).toBe(true)
    expect(get(state, 'recurrenceOn')).toBe(true)
    expect(get(state, 'countsMissedOccurrences')).toBe(false)
  })

  it('treats a Paused Series as Recurrence off, Karine Series, and paused', () => {
    const task: RecurrenceOwnershipTask = {
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
    }
    const state = seriesState(task)
    expect(get(state, 'kind')).toBe(SERIES_KIND.karinePaused)
    expect(get(state, 'karineOwned')).toBe(true)
    expect(get(state, 'recurrenceOn')).toBe(false)
    expect(get(state, 'countsMissedOccurrences')).toBe(false)
  })

  it('treats a Google Event with Recurrence on as Recurrence on, not a Karine Series, and not a Paused Series', () => {
    const task: RecurrenceOwnershipTask = {
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
      externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
    }
    const state = seriesState(task)
    expect(get(state, 'kind')).toBe(SERIES_KIND.googleOn)
    expect(get(state, 'karineOwned')).toBe(false)
    expect(get(state, 'recurrenceOn')).toBe(true)
    expect(get(state, 'countsMissedOccurrences')).toBe(false)
  })

  it('treats a paused Google Event as Recurrence off and not a Paused Series', () => {
    const task: RecurrenceOwnershipTask = {
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
      externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
    }
    const state = seriesState(task)
    expect(get(state, 'kind')).toBe(SERIES_KIND.googleOff)
    expect(get(state, 'karineOwned')).toBe(false)
    expect(get(state, 'recurrenceOn')).toBe(false)
    expect(get(state, 'countsMissedOccurrences')).toBe(false)
  })

  it('treats missing or empty Recurrence rrule as Recurrence off, not a Karine Series, and not a Paused Series', () => {
    const tasks = [
      {},
      { recurrence: undefined },
      { recurrence: { timezone: 'UTC', isActive: true } },
      { recurrence: { rrule: '', timezone: 'UTC', isActive: true } },
    ] as RecurrenceOwnershipTask[]
    expect(map(tasks, (task) => get(seriesState(task), 'kind'))).toEqual([
      SERIES_KIND.none,
      SERIES_KIND.none,
      SERIES_KIND.none,
      SERIES_KIND.none,
    ])
    expect(map(tasks, (task) => get(seriesState(task), 'recurrenceOn'))).toEqual([false, false, false, false])
    expect(map(tasks, (task) => get(seriesState(task), 'karineOwned'))).toEqual([false, false, false, false])
    expect(map(tasks, (task) => get(seriesState(task), 'kind') === SERIES_KIND.karineActive)).toEqual([
      false,
      false,
      false,
      false,
    ])
    expect(map(tasks, (task) => get(seriesState(task), 'kind') === SERIES_KIND.karinePaused)).toEqual([
      false,
      false,
      false,
      false,
    ])
  })

  it('treats omitted Recurrence isActive as Recurrence on and Karine-active Recurrence', () => {
    const tasks = [
      { recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC' } },
      { recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: undefined } },
    ] as RecurrenceOwnershipTask[]
    expect(map(tasks, (task) => get(seriesState(task), 'kind'))).toEqual([
      SERIES_KIND.karineActive,
      SERIES_KIND.karineActive,
    ])
    expect(map(tasks, (task) => get(seriesState(task), 'recurrenceOn'))).toEqual([true, true])
    expect(map(tasks, (task) => get(seriesState(task), 'karineOwned'))).toEqual([true, true])
    expect(map(tasks, (task) => get(seriesState(task), 'kind') === SERIES_KIND.karinePaused)).toEqual([false, false])
  })
})

describe('seriesState', () => {
  it('treats a Karine-active Series with Tracking as Recurrence on and counting Missed Occurrences', () => {
    expect(
      seriesState({
        recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
        tracking: { trackingIntervals: [{ startAt: 1000 }] },
      }),
    ).toEqual({
      kind: 'karine-active',
      karineOwned: true,
      recurrenceOn: true,
      countsMissedOccurrences: true,
    })
  })

  it('treats a Paused Series with Tracking as not counting Missed Occurrences', () => {
    expect(
      seriesState({
        recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
        tracking: { trackingIntervals: [{ startAt: 1000 }] },
      }),
    ).toEqual({
      kind: 'karine-paused',
      karineOwned: true,
      recurrenceOn: false,
      countsMissedOccurrences: false,
    })
  })

  it('treats a Google Event Series with Tracking as Recurrence on and not counting Missed Occurrences', () => {
    expect(
      seriesState({
        recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
        externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
        tracking: { trackingIntervals: [{ startAt: 1000 }] },
      }),
    ).toEqual({
      kind: 'google-on',
      karineOwned: false,
      recurrenceOn: true,
      countsMissedOccurrences: false,
    })
  })

  it('treats a capped Series with Tracking as Recurrence off after endAt and Recurrence on when nowMs is omitted', () => {
    const task = {
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, endAt: 1_000_000 },
      tracking: { trackingIntervals: [{ startAt: 1000 }] },
    }
    expect(seriesState(task, 1_000_001)).toEqual({
      kind: 'karine-active',
      karineOwned: true,
      recurrenceOn: false,
      countsMissedOccurrences: false,
    })
    expect(seriesState(task)).toEqual({
      kind: 'karine-active',
      karineOwned: true,
      recurrenceOn: true,
      countsMissedOccurrences: true,
    })
  })
})

describe('seriesState Missed Occurrence counting', () => {
  it('counts Missed Occurrences when a Karine-owned Recurrence-on Series has Tracking Intervals', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
          tracking: { trackingIntervals: [{ startAt: 1000 }] },
        }),
        'countsMissedOccurrences',
      ),
    ).toBe(true)
  })

  it('does not count Missed Occurrences when a Karine-owned Recurrence-on Series has no Tracking Intervals', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
        }),
        'countsMissedOccurrences',
      ),
    ).toBe(false)
  })

  it('does not count Missed Occurrences for a Paused Series even with Tracking Intervals', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: false },
          tracking: { trackingIntervals: [{ startAt: 1000 }] },
        }),
        'countsMissedOccurrences',
      ),
    ).toBe(false)
  })

  it('does not count Missed Occurrences for a Google Event Series even with Tracking Intervals', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
          externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
          tracking: { trackingIntervals: [{ startAt: 1000 }] },
        }),
        'countsMissedOccurrences',
      ),
    ).toBe(false)
  })

  it('does not count Missed Occurrences when Recurrence endAt is before nowMs even with Tracking Intervals', () => {
    expect(
      get(
        seriesState(
          {
            recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, endAt: 1_000_000 },
            tracking: { trackingIntervals: [{ startAt: 1000 }] },
          },
          1_000_001,
        ),
        'countsMissedOccurrences',
      ),
    ).toBe(false)
  })

  it('counts Missed Occurrences for a capped Series with Tracking Intervals when nowMs is omitted', () => {
    expect(
      get(
        seriesState({
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true, endAt: 1_000_000 },
          tracking: { trackingIntervals: [{ startAt: 1000 }] },
        }),
        'countsMissedOccurrences',
      ),
    ).toBe(true)
  })
})

describe('normalizeExceptionOccurrences', () => {
  it('drops non-finite Exception Occurrence slots, uniques, and sorts ascending', () => {
    expect(normalizeExceptionOccurrences([3000, Number.NaN, 1000, Number.POSITIVE_INFINITY, 1000, 2000])).toEqual([
      1000, 2000, 3000,
    ])
  })
})

describe('hasExceptionOccurrence', () => {
  it('is true for a listed Exception Occurrence slot and false otherwise', () => {
    const exceptionOccurrences = [1000, 2000]
    expect(map([1000, 3000], (slot) => hasExceptionOccurrence(exceptionOccurrences, slot))).toEqual([true, false])
  })

  it('finds a listed slot in unsorted duplicate Exception Occurrences without requiring a normalized list', () => {
    const exceptionOccurrences = [3000, 1000, 1000]
    expect(map([1000, 2000], (slot) => hasExceptionOccurrence(exceptionOccurrences, slot))).toEqual([true, false])
  })
})

describe('addExceptionOccurrence', () => {
  it('appends a finite Exception Occurrence slot and normalizes', () => {
    expect(addExceptionOccurrence([3000, 1000], 2000)).toEqual([1000, 2000, 3000])
  })

  it('ignores NaN and Infinity and still normalizes Exception Occurrences', () => {
    expect(
      map([Number.NaN, Number.POSITIVE_INFINITY], (slot) => addExceptionOccurrence([2000, Number.NaN, 1000], slot)),
    ).toEqual([
      [1000, 2000],
      [1000, 2000],
    ])
  })
})

describe('removeExceptionOccurrence', () => {
  it('strips that Exception Occurrence slot and leaves others', () => {
    expect(removeExceptionOccurrence([1000, 2000, 3000], 2000)).toEqual([1000, 3000])
  })
})
