import { describe, expect, it } from 'vitest'
import { filter, map } from 'lodash'
import { DateTime } from 'luxon'
import { buildPlanningList } from './planningList'
import type { ConvexTaskDoc } from './taskDoc'

const DAY_MS = 86_400_000
const BASE_DUE = 1_700_000_000_000

const googleCalendarSync = {
  googleEvent: {
    eventId: 'google_test_event',
    calendarId: 'google_test_calendar',
  },
}

const baseTask = (overrides: Partial<ConvexTaskDoc> & { _id: string }): ConvexTaskDoc => ({
  title: overrides.title ?? overrides._id,
  status: 'active',
  priority: 'Neutral',
  ownerId: 'user_1',
  teamId: 'team_a',
  ...overrides,
})

const dailyRecurrence = (rootTaskId: string, overrides: Record<string, unknown> = {}) => ({
  rrule: 'FREQ=DAILY',
  timezone: 'UTC',
  isActive: true,
  rootTaskId,
  ...overrides,
})

describe('buildPlanningList — base and due filters', () => {
  it('filters persisted tasks by status, priority, and title substring', () => {
    const allTasks = [
      baseTask({ _id: 't_match', title: 'Write REPORT now', priority: 'High', dueTime: BASE_DUE }),
      baseTask({ _id: 't_wrong_status', status: 'completed', priority: 'High', dueTime: BASE_DUE }),
      baseTask({ _id: 't_wrong_priority', title: 'report too', priority: 'Low', dueTime: BASE_DUE }),
      baseTask({ _id: 't_wrong_title', title: 'unrelated', priority: 'High', dueTime: BASE_DUE }),
    ]

    const result = buildPlanningList({
      allTasks,
      filters: { status: 'active', priorities: ['High'], title: 'report' },
      nowMs: BASE_DUE,
    })

    expect(map(result, '_id')).toEqual(['t_match'])
  })

  it('matches title case-insensitively even when a task has no title', () => {
    const allTasks = [
      baseTask({ _id: 't_untitled', title: undefined, dueTime: BASE_DUE }),
      baseTask({ _id: 't_titled', title: 'Plan Sprint', dueTime: BASE_DUE }),
    ]

    const result = buildPlanningList({ allTasks, filters: { title: 'sprint' }, nowMs: BASE_DUE })

    expect(map(result, '_id')).toEqual(['t_titled'])
  })

  it('applies tagIds and noTags filters', () => {
    const allTasks = [
      baseTask({ _id: 't_tagged', tagIds: ['tag_1'], dueTime: BASE_DUE }),
      baseTask({ _id: 't_other_tag', tagIds: ['tag_2'], dueTime: BASE_DUE }),
      baseTask({ _id: 't_untagged', dueTime: BASE_DUE }),
    ]

    const tagged = buildPlanningList({ allTasks, filters: { tagIds: ['tag_1'] }, nowMs: BASE_DUE })
    expect(map(tagged, '_id')).toEqual(['t_tagged'])

    const untagged = buildPlanningList({ allTasks, filters: { noTags: true }, nowMs: BASE_DUE })
    expect(map(untagged, '_id')).toEqual(['t_untagged'])
  })

  it('applies due-date window to persisted tasks unless skipDueDateFilter is set', () => {
    const allTasks = [
      baseTask({ _id: 't_before', dueTime: BASE_DUE - DAY_MS }),
      baseTask({ _id: 't_inside', dueTime: BASE_DUE + 1 }),
      baseTask({ _id: 't_after', dueTime: BASE_DUE + 3 * DAY_MS }),
      baseTask({ _id: 't_undated' }),
    ]
    const filters = { afterDueDate: BASE_DUE, beforeDueDate: BASE_DUE + 2 * DAY_MS }

    const windowed = buildPlanningList({ allTasks, filters, nowMs: BASE_DUE })
    expect(map(windowed, '_id')).toEqual(['t_inside'])

    const skipped = buildPlanningList({
      allTasks,
      filters: { ...filters, skipDueDateFilter: true },
      nowMs: BASE_DUE,
    })
    expect(map(skipped, '_id')).toEqual(['t_before', 't_inside', 't_after', 't_undated'])
  })

  it('applies completedAt day window and beforeCompletedAt filters', () => {
    const completedDay = BASE_DUE
    const allTasks = [
      baseTask({ _id: 't_completed_today', status: 'completed', completedAt: completedDay + 3_600_000 }),
      baseTask({ _id: 't_completed_later', status: 'completed', completedAt: completedDay + 2 * DAY_MS }),
      baseTask({ _id: 't_never_completed', status: 'completed' }),
    ]

    const byDay = buildPlanningList({
      allTasks,
      filters: { status: 'completed', completedAt: completedDay },
      nowMs: BASE_DUE,
    })
    expect(map(byDay, '_id')).toEqual(['t_completed_today'])

    const byBefore = buildPlanningList({
      allTasks,
      filters: { status: 'completed', beforeCompletedAt: completedDay + DAY_MS },
      nowMs: BASE_DUE,
    })
    expect(map(byBefore, '_id')).toEqual(['t_completed_today'])
  })

  it('returns sorted persisted tasks without expansion when status is not active', () => {
    const allTasks = [
      baseTask({
        _id: 'recurring_1',
        dueTime: BASE_DUE,
        recurrence: dailyRecurrence('recurring_1'),
      }),
      baseTask({ _id: 't_completed', status: 'completed', dueTime: BASE_DUE + DAY_MS }),
    ]

    const result = buildPlanningList({
      allTasks,
      filters: { status: 'completed', afterDueDate: BASE_DUE, beforeDueDate: BASE_DUE + 3 * DAY_MS },
      nowMs: BASE_DUE,
    })

    expect(map(result, '_id')).toEqual(['t_completed'])
  })

  it('sorts by dueTime then title, with undated tasks last', () => {
    const allTasks = [
      baseTask({ _id: 't_undated', title: 'aaa' }),
      baseTask({ _id: 't_late', title: 'bbb', dueTime: BASE_DUE + DAY_MS }),
      baseTask({ _id: 't_early_b', title: 'beta', dueTime: BASE_DUE }),
      baseTask({ _id: 't_early_a', title: 'alpha', dueTime: BASE_DUE }),
    ]

    const result = buildPlanningList({ allTasks, filters: { skipDueDateFilter: true }, nowMs: BASE_DUE })

    expect(map(result, '_id')).toEqual(['t_early_a', 't_early_b', 't_late', 't_undated'])
  })
})

describe('buildPlanningList — window and Virtual expansion', () => {
  it('uses injected nowMs for the expansion window, not wall clock', () => {
    const nowMs = Date.UTC(2020, 0, 15, 12, 0, 0)
    const baseDue = DateTime.fromMillis(nowMs, { zone: 'UTC' }).minus({ days: 3 }).startOf('day').toMillis()

    const result = buildPlanningList({
      allTasks: [
        baseTask({
          _id: 'recurring_clock',
          dueTime: baseDue,
          endTime: baseDue + 3_600_000,
          recurrence: dailyRecurrence('recurring_clock'),
        }),
      ],
      filters: { status: 'active' },
      nowMs,
    })

    const virtuals = filter(result, (t) => t._id.startsWith('recurring_clock::'))
    expect(virtuals.length).toBeGreaterThanOrEqual(1)
    const windowStart = DateTime.fromMillis(nowMs, { zone: 'UTC' }).startOf('day').toMillis()
    const windowEnd = DateTime.fromMillis(nowMs, { zone: 'UTC' }).plus({ days: 31 }).toMillis()
    for (const v of virtuals) {
      expect(v.dueTime).toBeGreaterThanOrEqual(windowStart)
      expect(v.dueTime).toBeLessThan(windowEnd)
    }
  })

  it('expands bounded upcoming recurring occurrences for a plain active listing without due bounds', () => {
    const nowMs = Date.UTC(2026, 2, 15, 12, 0, 0)
    const baseDue = DateTime.fromMillis(nowMs, { zone: 'UTC' }).minus({ days: 3 }).startOf('day').toMillis()

    const result = buildPlanningList({
      allTasks: [
        baseTask({
          _id: 'recurring_plain',
          dueTime: baseDue,
          endTime: baseDue + 3_600_000,
          recurrence: dailyRecurrence('recurring_plain'),
        }),
      ],
      filters: { status: 'active' },
      nowMs,
    })

    const virtuals = filter(result, (t) => t._id.startsWith('recurring_plain::'))
    expect(virtuals.length).toBeGreaterThanOrEqual(1)
    expect(virtuals.length).toBeLessThanOrEqual(7)

    const todayStart = DateTime.fromMillis(nowMs, { zone: 'UTC' }).startOf('day').toMillis()
    const defaultEnd = DateTime.fromMillis(nowMs, { zone: 'UTC' }).plus({ days: 31 }).startOf('day').toMillis()
    for (const v of virtuals) {
      expect(v.dueTime).toBeGreaterThanOrEqual(todayStart)
      expect(v.dueTime).toBeLessThan(defaultEnd)
    }
  })

  it('never expands Google Event Series into virtual occurrence cards (ADR 0014)', () => {
    const googleHead = baseTask({
      _id: 'recurring_google',
      dueTime: BASE_DUE,
      endTime: BASE_DUE + 3_600_000,
      ...googleCalendarSync,
      recurrence: dailyRecurrence('recurring_google'),
    })

    const result = buildPlanningList({
      allTasks: [googleHead],
      filters: { status: 'active', afterDueDate: BASE_DUE, beforeDueDate: BASE_DUE + 4 * DAY_MS },
      nowMs: BASE_DUE,
    })

    expect(filter(result, (t) => t._id.startsWith('recurring_google::'))).toHaveLength(0)
    expect(result.some((t) => t._id === 'recurring_google')).toBe(true)
  })

  it('keeps an hourly Google Event Series as persisted head only, without hourly virtual cards', () => {
    const fixedNow = Date.UTC(2026, 0, 15, 12, 0, 0)

    const result = buildPlanningList({
      allTasks: [
        baseTask({
          _id: 'hourly_rec',
          dueTime: fixedNow,
          endTime: fixedNow + 3_600_000,
          ...googleCalendarSync,
          recurrence: dailyRecurrence('hourly_rec', { rrule: 'FREQ=HOURLY;INTERVAL=1' }),
        }),
      ],
      filters: { status: 'active', afterDueDate: fixedNow, beforeDueDate: Date.UTC(2026, 1, 1, 0, 0, 0) },
      nowMs: fixedNow,
    })

    expect(filter(result, (t) => t._id.startsWith('hourly_rec::'))).toHaveLength(0)
    expect(result.some((t) => t._id === 'hourly_rec')).toBe(true)
  })

  it('virtualWindowStart moves the expansion window without filtering older persisted tasks', () => {
    const fixedNow = Date.UTC(2026, 2, 10, 6, 0, 0)
    // User at UTC-10: their day ends at 10:00Z and started before the server start of day.
    const localDayEnd = Date.UTC(2026, 2, 10, 10, 0, 0)
    const localMorningSlot = Date.UTC(2026, 2, 9, 18, 0, 0)

    const allTasks = [
      baseTask({
        _id: 'recurring_1',
        dueTime: localMorningSlot - DAY_MS,
        endTime: localMorningSlot - DAY_MS + 3_600_000,
        ...googleCalendarSync,
        recurrence: dailyRecurrence('recurring_1'),
      }),
      baseTask({ _id: 'ancient_overdue', dueTime: Date.UTC(2025, 0, 1) }),
    ]

    const result = buildPlanningList({
      allTasks,
      filters: { status: 'active', beforeDueDate: localDayEnd },
      virtualWindowStart: localDayEnd - DAY_MS,
      nowMs: fixedNow,
    })

    const ids = map(result, '_id')
    expect(ids).toContain('ancient_overdue')
    expect(filter(ids, (id) => id.startsWith('recurring_1::'))).toHaveLength(0)
    expect(ids).toContain('recurring_1')
  })

  it('does not produce a virtual for a slot that has a persisted completion', { timeout: 15_000 }, () => {
    const tomorrowDue = BASE_DUE + DAY_MS
    const allTasks = [
      baseTask({
        _id: 'recurring_1',
        dueTime: BASE_DUE,
        recurrence: dailyRecurrence('recurring_1'),
      }),
      baseTask({
        _id: 'completed_occ',
        status: 'completed',
        dueTime: tomorrowDue,
        completedAt: tomorrowDue + 1000,
        recurrence: dailyRecurrence('recurring_1', { isActive: false }),
      }),
    ]

    const result = buildPlanningList({
      allTasks,
      filters: { status: 'active', afterDueDate: tomorrowDue, beforeDueDate: BASE_DUE + 2 * DAY_MS },
      nowMs: Date.UTC(2026, 8, 19),
    })

    expect(filter(result, (t) => t._id === `recurring_1::${tomorrowDue}`)).toHaveLength(0)
  })

  it('suppresses the virtual at originalOccurrenceDueTime but keeps the rescheduled detached occurrence', () => {
    const originalSlot = BASE_DUE + DAY_MS
    const rescheduledSlot = BASE_DUE + DAY_MS + 7_200_000

    const allTasks = [
      baseTask({
        _id: 'recurring_1',
        dueTime: BASE_DUE,
        endTime: BASE_DUE + 3_600_000,
        ...googleCalendarSync,
        recurrence: dailyRecurrence('recurring_1'),
      }),
      baseTask({
        _id: 'detached_moved',
        dueTime: rescheduledSlot,
        originalOccurrenceDueTime: originalSlot,
        recurrence: dailyRecurrence('recurring_1', { isActive: false, previousTaskId: 'recurring_1' }),
      }),
    ]

    const result = buildPlanningList({
      allTasks,
      filters: { status: 'active', afterDueDate: originalSlot, beforeDueDate: BASE_DUE + 2 * DAY_MS },
      nowMs: BASE_DUE,
    })

    expect(filter(result, (t) => t._id === `recurring_1::${originalSlot}`)).toHaveLength(0)
    const detached = filter(result, (t) => t._id === 'detached_moved')
    expect(detached).toHaveLength(1)
    expect(detached[0].dueTime).toBe(rescheduledSlot)
  })

  // LEFTOVER TOLERANCE (ADR-0016): pre-migration rows may still carry exceptionDates; expansion must honor them.
  it('respects leftover exception dates when expanding recurring tasks', () => {
    const tomorrowDue = BASE_DUE + DAY_MS
    const tomorrowDayStart = tomorrowDue - (tomorrowDue % DAY_MS)

    const result = buildPlanningList({
      allTasks: [
        baseTask({
          _id: 'recurring_1',
          dueTime: BASE_DUE,
          recurrence: dailyRecurrence('recurring_1', { exceptionDates: [tomorrowDayStart] }),
        }),
      ],
      filters: { status: 'active', afterDueDate: tomorrowDue, beforeDueDate: BASE_DUE + 2 * DAY_MS },
      nowMs: Date.UTC(2026, 8, 19),
    })

    expect(filter(result, (t) => t._id.startsWith('recurring_1::'))).toHaveLength(0)
  })

  it('applies the base filter (priority) to virtual occurrences', () => {
    const result = buildPlanningList({
      allTasks: [
        baseTask({
          _id: 'recurring_1',
          priority: 'Low',
          dueTime: BASE_DUE,
          recurrence: dailyRecurrence('recurring_1'),
        }),
      ],
      filters: {
        status: 'active',
        priorities: ['High'],
        afterDueDate: BASE_DUE + DAY_MS,
        beforeDueDate: BASE_DUE + 3 * DAY_MS,
      },
      nowMs: BASE_DUE,
    })

    expect(result).toHaveLength(0)
  })

  it(
    'does not generate unbounded historical virtuals for a beforeDueDate-only active listing',
    { timeout: 15_000 },
    () => {
      const nowMs = Date.UTC(2026, 2, 15, 12, 0, 0)
      const beforeDueDate = DateTime.fromMillis(nowMs, { zone: 'UTC' }).plus({ days: 1 }).startOf('day').toMillis()

      const result = buildPlanningList({
        allTasks: [
          baseTask({
            _id: 'recurring_old',
            dueTime: DateTime.fromISO('2020-01-01T00:00:00.000Z').toMillis(),
            recurrence: dailyRecurrence('recurring_old'),
          }),
        ],
        filters: { status: 'active', beforeDueDate },
        nowMs,
      })

      const virtuals = filter(result, (t) => t._id.startsWith('recurring_old::'))
      expect(virtuals.length).toBeLessThanOrEqual(7)
      const todayStart = DateTime.fromMillis(nowMs, { zone: 'UTC' }).startOf('day').toMillis()
      for (const v of virtuals) {
        expect(v.dueTime).toBeGreaterThanOrEqual(todayStart)
        expect(v.dueTime).toBeLessThan(beforeDueDate)
      }
    },
  )

  it.each([
    { zone: 'UTC', nowMs: Date.UTC(2026, 10, 24, 10), startOfToday: Date.UTC(2026, 10, 24) },
    // West of UTC: local midnight (08:00Z) falls after UTC midnight, and a 23:00 local slot sits between them.
    {
      zone: 'America/Los_Angeles',
      nowMs: Date.UTC(2026, 10, 24, 10),
      startOfToday: Date.UTC(2026, 10, 24, 8),
    },
  ])('keeps a stale Series head out of a Late list, as Today does, in $zone', ({ zone, nowMs, startOfToday }) => {
    const allTasks = [
      baseTask({
        _id: 'recurring_1',
        dueTime: startOfToday - 3 * DAY_MS - 3_600_000,
        recurrence: dailyRecurrence('recurring_1', { timezone: zone }),
      }),
      baseTask({ _id: 'late_once', dueTime: startOfToday - 2 * DAY_MS }),
    ]

    const late = buildPlanningList({
      allTasks,
      filters: { status: 'active', beforeDueDate: startOfToday },
      nowMs,
    })
    const today = buildPlanningList({
      allTasks,
      filters: { status: 'active', beforeDueDate: startOfToday + DAY_MS },
      virtualWindowStart: startOfToday,
      nowMs,
    })

    expect(map(late, '_id')).toEqual(
      map(
        filter(today, (task) => (task.dueTime ?? 0) < startOfToday),
        '_id',
      ),
    )
    expect(map(late, '_id')).toContain('late_once')
    expect(map(late, '_id')).not.toContain('recurring_1')
  })

  it('skips expansion entirely when the resolved window is empty', () => {
    const root = baseTask({
      _id: 'recurring_1',
      dueTime: BASE_DUE,
      recurrence: dailyRecurrence('recurring_1'),
    })

    const result = buildPlanningList({
      allTasks: [root],
      filters: {
        status: 'active',
        afterDueDate: BASE_DUE + 2 * DAY_MS,
        beforeDueDate: BASE_DUE,
        skipDueDateFilter: true,
      },
      nowMs: BASE_DUE,
    })

    expect(map(result, '_id')).toEqual(['recurring_1'])
  })
})
