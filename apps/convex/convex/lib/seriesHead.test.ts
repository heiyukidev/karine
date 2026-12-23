import { describe, expect, it } from 'vitest'
import { DateTime } from 'luxon'
import { assign, get, map } from 'lodash'
import { SERIES_KIND, normalizeTrackingIntervals, openIntervalStartAt, seriesState } from '@karine/types/series'
import {
  isArchivedHabitSeries,
  isArchivedHabitTask,
  isTrackingEnabledForSeries,
  loadSeries,
  resolveSeriesContext,
  resolveLiveHead,
  resolveTrackingForAttach,
  trackingFromIntervals,
} from './seriesHead'
import { fromConvexTask, trackingFromPersistence, type ConvexTaskDoc } from './taskDoc'
import { createMultiTableMockCtx } from '../tasks.interactions.fixture.test'

const timezone = 'America/New_York'

const baseHeadTask = (overrides: Partial<ConvexTaskDoc> = {}): ConvexTaskDoc => ({
  _id: 'habit_root',
  title: 'Morning run',
  status: 'active',
  priority: 'Neutral',
  ownerId: 'user_1',
  teamId: 'team_1',
  dueTime: DateTime.fromObject({ year: 2026, month: 3, day: 1, hour: 7 }, { zone: timezone }).toMillis(),
  tracking: {
    trackingIntervals: [
      { startAt: DateTime.fromObject({ year: 2026, month: 3, day: 10 }, { zone: timezone }).toMillis() },
    ],
  },
  recurrence: {
    rrule: 'FREQ=DAILY',
    timezone,
    isActive: true,
    rootTaskId: 'habit_root',
  },
  ...overrides,
})

describe('resolveLiveHead', () => {
  const t0 = DateTime.fromObject({ year: 2026, month: 7, day: 20, hour: 7 }, { zone: timezone }).toMillis()
  const t1 = DateTime.fromObject({ year: 2026, month: 7, day: 21, hour: 7 }, { zone: timezone }).toMillis()

  const root: ConvexTaskDoc = {
    _id: 'habit_root',
    title: 'Morning run',
    status: 'completed',
    priority: 'Neutral',
    ownerId: 'user_1',
    teamId: 'team_1',
    dueTime: t0,
    completedAt: t0,
    tracking: { trackingIntervals: [{ startAt: t0 }] },
    recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: false, rootTaskId: 'habit_root' },
  }

  const activeHead: ConvexTaskDoc = {
    ...root,
    _id: 'habit_next',
    status: 'active',
    dueTime: t1,
    completedAt: undefined,
    tracking: { trackingIntervals: [{ startAt: t0 }] },
    recurrence: {
      rrule: 'FREQ=DAILY',
      timezone,
      isActive: true,
      rootTaskId: 'habit_root',
      previousTaskId: 'habit_root',
    },
  }

  it('resolves the active head, not the completed root', () => {
    const resolved = resolveLiveHead([root, activeHead])
    expect(resolved._id).toBe('habit_next')
  })

  it('falls back to Tracking on the completed root when the active head lacks Tracking', () => {
    const activeHeadWithoutTracking: ConvexTaskDoc = {
      ...activeHead,
      tracking: undefined,
    }
    const rootWithTracking: ConvexTaskDoc = {
      ...root,
      tracking: { trackingIntervals: [{ startAt: t0 }] },
    }

    const resolved = resolveLiveHead([rootWithTracking, activeHeadWithoutTracking])
    expect(resolved._id).toBe('habit_next')
  })

  it('treats Tracking as enabled when config lives only on the completed root', () => {
    const activeHeadWithoutTracking: ConvexTaskDoc = {
      ...activeHead,
      tracking: undefined,
    }
    const rootWithTracking: ConvexTaskDoc = {
      ...root,
      tracking: { trackingIntervals: [{ startAt: t0 }] },
    }
    const members = [rootWithTracking, activeHeadWithoutTracking]

    expect(isTrackingEnabledForSeries(activeHeadWithoutTracking, members)).toBe(true)
    expect(isTrackingEnabledForSeries(rootWithTracking, members)).toBe(true)
  })

  it('resolveSeriesContext resolves head and Tracking for mutation gating', () => {
    const activeHeadWithoutTracking: ConvexTaskDoc = {
      ...activeHead,
      tracking: undefined,
    }
    const rootWithTracking: ConvexTaskDoc = {
      ...root,
      tracking: { trackingIntervals: [{ startAt: t0 }] },
    }
    const members = [rootWithTracking, activeHeadWithoutTracking]

    const context = resolveSeriesContext(rootWithTracking, members)

    expect(context.rootTaskId).toBe('habit_root')
    expect(context.headTask._id).toBe('habit_next')
    expect(context.tracking?.trackingIntervals).toEqual([{ startAt: t0 }])
  })

  it('reports Tracking off when the head has no active Recurrence', () => {
    const rootWithTracking: ConvexTaskDoc = {
      ...root,
      tracking: { trackingIntervals: [{ startAt: t0 }] },
    }
    const activeHeadEnded: ConvexTaskDoc = {
      ...activeHead,
      tracking: { trackingIntervals: [{ startAt: t0 }] },
      recurrence: { ...activeHead.recurrence!, isActive: false },
    }
    const members = [rootWithTracking, activeHeadEnded]

    expect(isTrackingEnabledForSeries(activeHeadEnded, members)).toBe(false)
  })

  it('reports Tracking off when the Series has no active Recurrence on the head', () => {
    const rootWithTracking: ConvexTaskDoc = {
      ...root,
      tracking: { trackingIntervals: [{ startAt: t0 }] },
    }
    const activeHeadNoRecurrence: ConvexTaskDoc = {
      ...activeHead,
      tracking: { trackingIntervals: [{ startAt: t0 }] },
      recurrence: undefined,
    }
    const members = [rootWithTracking, activeHeadNoRecurrence]

    expect(isTrackingEnabledForSeries(activeHeadNoRecurrence, members)).toBe(false)
  })
})

describe('loadSeries', () => {
  const t0 = DateTime.fromObject({ year: 2026, month: 7, day: 20, hour: 7 }, { zone: timezone }).toMillis()
  const t1 = DateTime.fromObject({ year: 2026, month: 7, day: 21, hour: 7 }, { zone: timezone }).toMillis()

  const rootWithHabit: ConvexTaskDoc = {
    _id: 'habit_root',
    title: 'Morning run',
    status: 'completed',
    priority: 'Neutral',
    ownerId: 'user_1',
    teamId: 'team_1',
    dueTime: t0,
    completedAt: t0,
    tracking: { trackingIntervals: [{ startAt: t0 }] },
    recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: false, rootTaskId: 'habit_root' },
  }

  const activeHeadWithoutHabit: ConvexTaskDoc = {
    ...rootWithHabit,
    _id: 'habit_next',
    status: 'active',
    dueTime: t1,
    completedAt: undefined,
    tracking: undefined,
    recurrence: {
      rrule: 'FREQ=DAILY',
      timezone,
      isActive: true,
      rootTaskId: 'habit_root',
      previousTaskId: 'habit_root',
    },
  }

  const members = [rootWithHabit, activeHeadWithoutHabit]
  const expected = resolveSeriesContext(rootWithHabit, members)

  const ctxWithMembers = () => createMultiTableMockCtx({ tasks: members })

  it('matches resolveSeriesContext for head, root, and tracking given members in ctx', async () => {
    const ctx = ctxWithMembers()
    const series = await loadSeries(ctx as never, 'habit_root')

    expect(series).not.toBeNull()
    expect(get(series, 'rootTaskId')).toBe(expected.rootTaskId)
    expect(get(series, ['headTask', '_id'])).toBe(expected.headTask._id)
    expect(get(series, ['writeTask', '_id'])).toBe(expected.headTask._id)
    expect(get(series, 'tracking')).toEqual(expected.tracking)
    expect(get(series, ['loadedTask', '_id'])).toBe('habit_root')
    expect(map(get(series, 'members'), '_id')).toEqual(['habit_root', 'habit_next'])
  })

  it('resolves the same head when loaded from a non-head member', async () => {
    const ctx = ctxWithMembers()
    const series = await loadSeries(ctx as never, 'habit_next')
    const fromMember = resolveSeriesContext(activeHeadWithoutHabit, members)

    expect(get(series, ['headTask', '_id'])).toBe(fromMember.headTask._id)
    expect(get(series, ['writeTask', '_id'])).toBe(fromMember.headTask._id)
    expect(get(series, 'rootTaskId')).toBe(fromMember.rootTaskId)
    expect(get(series, 'tracking')).toEqual(fromMember.tracking)
  })

  it('returns the loaded task as write target for a singleton with no rrule', async () => {
    const singleton: ConvexTaskDoc = {
      _id: 'solo',
      title: 'Buy milk',
      status: 'active',
      priority: 'Neutral',
      ownerId: 'user_1',
      teamId: 'team_1',
    }
    const ctx = createMultiTableMockCtx({ tasks: [singleton] })
    const series = await loadSeries(ctx as never, 'solo')

    expect(get(series, 'rootTaskId')).toBe('solo')
    expect(get(series, ['headTask', '_id'])).toBe('solo')
    expect(get(series, ['writeTask', '_id'])).toBe('solo')
    expect(get(series, 'members')).toHaveLength(1)
    expect(get(series, ['members', 0, '_id'])).toBe('solo')
  })
})

describe('tracking intervals', () => {
  it('normalizes Tracking Intervals', () => {
    const trackingStartAt = DateTime.fromObject({ year: 2026, month: 3, day: 10 }, { zone: timezone }).toMillis()
    expect(
      normalizeTrackingIntervals(trackingFromPersistence({ trackingIntervals: [{ startAt: trackingStartAt }] })),
    ).toEqual([{ startAt: trackingStartAt }])
  })
})

describe('resolveTrackingForAttach', () => {
  it('preserves intervals when updating recurrence on an active series', () => {
    const prior = DateTime.fromObject({ year: 2026, month: 1, day: 5 }, { zone: timezone }).toMillis()
    const existing = {
      trackingIntervals: [{ startAt: prior }],
    }
    expect(
      resolveTrackingForAttach({
        existingHabit: existing,
        head: { recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true } },
      }),
    ).toEqual(existing)
  })

  it('opens a Tracking Interval at attach time after Recurrence-off', () => {
    const prior = DateTime.fromObject({ year: 2026, month: 1, day: 5 }, { zone: timezone }).toMillis()
    const before = Date.now()
    const next = resolveTrackingForAttach({
      existingHabit: { trackingIntervals: [{ startAt: prior }] },
      head: {},
    })
    expect(openIntervalStartAt(trackingFromPersistence(next))).toBeGreaterThanOrEqual(before)
    expect(openIntervalStartAt(trackingFromPersistence(next))).not.toBe(prior)
  })

  it('opens a Tracking Interval at now when none exists', () => {
    const before = Date.now()
    const next = resolveTrackingForAttach({ existingHabit: null, head: {} })
    expect(openIntervalStartAt(trackingFromPersistence(next))).toBeGreaterThanOrEqual(before)
  })
})

describe('resolveSeriesContext tracking', () => {
  it('reads a leftover nest habit as Tracking Intervals, never as the raw leftover', () => {
    const trackingStartAt = DateTime.fromObject({ year: 2026, month: 1, day: 5 }, { zone: timezone }).toMillis()
    const head = baseHeadTask({ tracking: undefined, habit: { trackingStartAt, isEnabled: true } })
    const { tracking } = resolveSeriesContext(head, [head])
    expect(tracking).toEqual({ trackingIntervals: [{ startAt: trackingStartAt }] })
  })
})

describe('toConvexTracking', () => {
  it('persists Tracking Intervals without leftover trackingStartAt', () => {
    const startAt = DateTime.fromObject({ year: 2026, month: 1, day: 5 }, { zone: timezone }).toMillis()
    const persisted = trackingFromIntervals([{ startAt }])
    expect(persisted).toEqual({ trackingIntervals: [{ startAt }] })
    expect(persisted).not.toHaveProperty('trackingStartAt')
  })
})

describe('archived Series membership', () => {
  const t0 = DateTime.fromObject({ year: 2026, month: 7, day: 20, hour: 7 }, { zone: timezone }).toMillis()

  const activeMember: ConvexTaskDoc = assign({}, baseHeadTask(), {
    _id: 'habit_head',
    dueTime: t0,
    tracking: { trackingIntervals: [{ startAt: t0 }] },
    recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: true, rootTaskId: 'habit_head' },
  })

  it('does not treat an active Series with Tracking as archived', () => {
    expect(isArchivedHabitSeries([activeMember])).toBe(false)
  })

  it('treats a Series of only completed Materialized occurrences as archived', () => {
    const completedMaterialized: ConvexTaskDoc = assign({}, activeMember, {
      _id: 'habit_occ',
      status: 'completed',
      dueTime: t0,
      completedAt: t0,
      originalOccurrenceDueTime: t0,
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone,
        isActive: true,
        rootTaskId: 'habit_head',
        previousTaskId: 'habit_head',
      },
    })
    expect(isArchivedHabitSeries([completedMaterialized])).toBe(true)
  })

  it('treats a fully archived Series as archived even when recurrenceOn is true on a member', () => {
    const archivedWithRecurrenceOn: ConvexTaskDoc = assign({}, activeMember, { status: 'archived' })
    expect(isArchivedHabitSeries([archivedWithRecurrenceOn])).toBe(true)
  })

  it('does not treat an Ended Series as archived', () => {
    const endedMember: ConvexTaskDoc = assign({}, activeMember, {
      recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: false, rootTaskId: 'habit_head' },
    })
    expect(isArchivedHabitSeries([endedMember])).toBe(false)
  })

  it('does not treat a Series as archived when an Ended member sits beside a live head', () => {
    const endedMember: ConvexTaskDoc = assign({}, activeMember, {
      _id: 'habit_ended',
      recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: false, rootTaskId: 'habit_head' },
    })
    expect(isArchivedHabitSeries([endedMember, activeMember])).toBe(false)
  })
})

describe('archived habit series lifecycle', () => {
  const t0 = DateTime.fromObject({ year: 2026, month: 7, day: 20, hour: 7 }, { zone: timezone }).toMillis()
  const t1 = DateTime.fromObject({ year: 2026, month: 7, day: 21, hour: 7 }, { zone: timezone }).toMillis()

  const archivedRoot: ConvexTaskDoc = {
    _id: 'habit_root',
    title: 'Morning run',
    status: 'archived',
    priority: 'Neutral',
    ownerId: 'user_1',
    teamId: 'team_1',
    dueTime: t0,
    tracking: { trackingIntervals: [{ startAt: t0 }] },
    recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: false, rootTaskId: 'habit_root' },
  }

  const archivedHead: ConvexTaskDoc = {
    ...archivedRoot,
    _id: 'habit_next',
    status: 'archived',
    dueTime: t1,
    tracking: { trackingIntervals: [{ startAt: t0 }] },
    recurrence: {
      rrule: 'FREQ=DAILY',
      timezone,
      isActive: true,
      rootTaskId: 'habit_root',
      previousTaskId: 'habit_root',
    },
  }

  const activeHead: ConvexTaskDoc = {
    ...archivedRoot,
    _id: 'habit_live',
    status: 'active',
    dueTime: t1,
    tracking: { trackingIntervals: [{ startAt: t0 }] },
    recurrence: {
      rrule: 'FREQ=DAILY',
      timezone,
      isActive: true,
      rootTaskId: 'habit_root',
      previousTaskId: 'habit_root',
    },
  }

  it('detects a fully archived habit series', () => {
    const series = [archivedRoot, archivedHead]
    expect(isArchivedHabitSeries(series)).toBe(true)
    expect(isArchivedHabitTask(archivedHead, series)).toBe(true)
  })

  it('does not treat a series with a live member as archived', () => {
    const series = [archivedRoot, activeHead]
    expect(isArchivedHabitSeries(series)).toBe(false)
    expect(isArchivedHabitTask(archivedRoot, series)).toBe(false)
  })

  it('does not treat a series with a live recurrence head lacking habit config as archived', () => {
    const liveHeadWithoutHabit: ConvexTaskDoc = {
      ...archivedHead,
      _id: 'habit_live',
      status: 'active',
      tracking: undefined,
    }
    const series = [archivedRoot, archivedHead, liveHeadWithoutHabit]
    expect(isArchivedHabitSeries(series)).toBe(false)
    expect(isArchivedHabitTask(archivedRoot, series)).toBe(false)
  })

  it('treats a series as archived when only deleted members remain besides archived ones', () => {
    const deletedHead: ConvexTaskDoc = {
      ...archivedHead,
      _id: 'habit_deleted',
      status: 'deleted',
    }
    const series = [archivedRoot, archivedHead, deletedHead]
    expect(isArchivedHabitSeries(series)).toBe(true)
    expect(isArchivedHabitTask(archivedHead, series)).toBe(true)
  })

  it('treats a series as archived when completed materialized occurrences remain', () => {
    const completedOccurrence: ConvexTaskDoc = {
      ...archivedHead,
      _id: 'habit_completed_occ',
      status: 'completed',
      dueTime: t0,
      completedAt: t0,
      originalOccurrenceDueTime: t0,
      tracking: { trackingIntervals: [{ startAt: t0 }] },
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone,
        isActive: false,
        rootTaskId: 'habit_root',
        previousTaskId: 'habit_root',
      },
    }
    const series = [archivedRoot, archivedHead, completedOccurrence]
    expect(isArchivedHabitSeries(series)).toBe(true)
    expect(isArchivedHabitTask(archivedHead, series)).toBe(true)
  })
})

describe('recurrence ownership adapters', () => {
  it('treats a Karine-owned active Recurrence as a Karine Series that is active Recurrence', () => {
    const state = seriesState(fromConvexTask(baseHeadTask()))
    expect(get(state, 'karineOwned')).toBe(true)
    expect(get(state, 'kind') === SERIES_KIND.karinePaused).toBe(false)
    expect(get(state, 'kind')).toBe(SERIES_KIND.karineActive)
  })

  it('maps googleEvent.eventId to ExternalTaskSourceKind.GoogleEvent', () => {
    const googleHead = baseHeadTask({
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1' },
    })
    const state = seriesState(fromConvexTask(googleHead))
    expect(get(state, 'karineOwned')).toBe(false)
    expect(get(state, 'kind') === SERIES_KIND.karineActive).toBe(false)
    expect(get(state, 'kind') === SERIES_KIND.karinePaused).toBe(false)
  })

  it('treats a Karine-owned Paused Series as a Karine Series that is not active Recurrence', () => {
    const paused = baseHeadTask({
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone,
        isActive: false,
        rootTaskId: 'habit_root',
      },
    })
    const state = seriesState(fromConvexTask(paused))
    expect(get(state, 'karineOwned')).toBe(true)
    expect(get(state, 'kind')).toBe(SERIES_KIND.karinePaused)
    expect(get(state, 'kind') === SERIES_KIND.karineActive).toBe(false)
  })

  it('does not treat a Google Event Series with Recurrence off as a Paused Series', () => {
    const googlePaused = baseHeadTask({
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1' },
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone,
        isActive: false,
        rootTaskId: 'habit_root',
      },
    })
    const state = seriesState(fromConvexTask(googlePaused))
    expect(get(state, 'kind') === SERIES_KIND.karinePaused).toBe(false)
    expect(get(state, 'karineOwned')).toBe(false)
    expect(get(state, 'kind') === SERIES_KIND.karineActive).toBe(false)
  })

  it('recurrenceOn is false when endAt is in the past', () => {
    const nowMs = DateTime.fromObject({ year: 2026, month: 3, day: 20, hour: 12 }, { zone: timezone }).toMillis()
    const ended = baseHeadTask({
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone,
        isActive: true,
        rootTaskId: 'habit_root',
        endAt: nowMs - 1,
      },
    })
    expect(get(seriesState(fromConvexTask(ended), nowMs), 'recurrenceOn')).toBe(false)
    expect(get(seriesState(fromConvexTask(ended), nowMs - 1), 'recurrenceOn')).toBe(true)
  })
})
