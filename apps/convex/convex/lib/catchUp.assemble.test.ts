import { describe, expect, it } from 'vitest'
import { map } from 'lodash'
import { assembleCatchUpBacklog } from './catchUp'
import type { ConvexTaskDoc } from './taskDoc'

const VIEWER = 'user_viewer'
const OTHER = 'user_other'
const TEAM_A = 'team_a'
const TEAM_B = 'team_b'

const START_OF_TODAY = Date.UTC(2026, 0, 15, 0, 0, 0)
const START_OF_TOMORROW = Date.UTC(2026, 0, 16, 0, 0, 0)
const NOW_NOON = Date.UTC(2026, 0, 15, 12, 0, 0)

const OVERDUE_DUE = Date.UTC(2026, 0, 14, 8, 0, 0)
const DUE_TODAY = Date.UTC(2026, 0, 15, 8, 0, 0)
const DUE_TOMORROW = Date.UTC(2026, 0, 16, 8, 0, 0)
const WEEKLY_OVERDUE_SLOT = Date.UTC(2026, 0, 12, 8, 0, 0)
const DAILY_TODAY_SLOT = Date.UTC(2026, 0, 15, 8, 0, 0)

const teamById = {
  [TEAM_A]: { name: 'Inbox' },
  [TEAM_B]: { name: 'Work' },
}

const baseTask = (overrides: Partial<ConvexTaskDoc> & { _id: string }): ConvexTaskDoc => ({
  title: overrides.title ?? overrides._id,
  status: 'active',
  ownerId: VIEWER,
  teamId: TEAM_A,
  ...overrides,
})

const assemble = (
  tasks: ConvexTaskDoc[],
  opts?: {
    membershipTaskIds?: Set<string>
    hiddenAttentionKeys?: Set<string>
    nowMs?: number
    viewerUserId?: string
  },
) =>
  assembleCatchUpBacklog({
    tasks,
    membershipTaskIds: opts?.membershipTaskIds ?? new Set(),
    viewerUserId: opts?.viewerUserId ?? VIEWER,
    nowMs: opts?.nowMs ?? NOW_NOON,
    startOfToday: START_OF_TODAY,
    startOfTomorrow: START_OF_TOMORROW,
    hiddenAttentionKeys: opts?.hiddenAttentionKeys ?? new Set(),
    teamById,
  })

const ids = (cards: Array<{ _id: string }>) => map(cards, '_id')

describe('assembleCatchUpBacklog', () => {
  describe('overdue vs due-today', () => {
    it('splits persisted tasks by known dueTimes and drops undated, future, and inactive rows', () => {
      const overdue = baseTask({ _id: 'plain_overdue', dueTime: OVERDUE_DUE })
      const dueToday = baseTask({ _id: 'plain_today', dueTime: DUE_TODAY, teamId: TEAM_B })
      const tomorrow = baseTask({ _id: 'plain_tomorrow', dueTime: DUE_TOMORROW })
      const undated = baseTask({ _id: 'plain_undated' })
      const completed = baseTask({ _id: 'plain_done', dueTime: OVERDUE_DUE, status: 'completed' })
      const extraActive = baseTask({
        _id: 'extra_active',
        dueTime: OVERDUE_DUE,
      })

      const backlog = assemble([overdue, dueToday, tomorrow, undated, completed, extraActive])

      expect(ids(backlog.overdue)).toEqual(['plain_overdue', 'extra_active'])
      expect(backlog.overdue[0]?.dueTime).toBe(OVERDUE_DUE)
      expect(backlog.overdue[0]?.teamName).toBe('Inbox')
      expect(ids(backlog.dueToday)).toEqual(['plain_today'])
      expect(backlog.dueToday[0]?.dueTime).toBe(DUE_TODAY)
      expect(backlog.dueToday[0]?.teamName).toBe('Work')
    })

    it('sorts each bucket by dueTime', () => {
      const laterOverdue = baseTask({ _id: 'later', dueTime: Date.UTC(2026, 0, 14, 16, 0, 0) })
      const earlierOverdue = baseTask({ _id: 'earlier', dueTime: Date.UTC(2026, 0, 13, 8, 0, 0) })

      const backlog = assemble([laterOverdue, earlierOverdue])

      expect(ids(backlog.overdue)).toEqual(['earlier', 'later'])
    })
  })

  describe('membership-actionable filter', () => {
    it('keeps owner tasks and placed membership tasks, drops others', () => {
      const owned = baseTask({ _id: 'owned', dueTime: OVERDUE_DUE })
      const placed = baseTask({
        _id: 'placed_share',
        ownerId: OTHER,
        teamId: TEAM_B,
        dueTime: DUE_TODAY,
      })
      const stranger = baseTask({
        _id: 'stranger',
        ownerId: OTHER,
        dueTime: OVERDUE_DUE,
      })

      const backlog = assemble([owned, placed, stranger], {
        membershipTaskIds: new Set(['placed_share']),
      })

      expect(ids(backlog.overdue)).toEqual(['owned'])
      expect(ids(backlog.dueToday)).toEqual(['placed_share'])
    })
  })

  describe('attention hide', () => {
    it('hides a persisted card whose task attention key is active', () => {
      const overdue = baseTask({ _id: 'plain_overdue', dueTime: OVERDUE_DUE })
      const dueToday = baseTask({ _id: 'plain_today', dueTime: DUE_TODAY })

      const backlog = assemble([overdue, dueToday], {
        hiddenAttentionKeys: new Set(['task:plain_overdue']),
      })

      expect(ids(backlog.overdue)).toEqual([])
      expect(ids(backlog.dueToday)).toEqual(['plain_today'])
    })
  })

  describe('Karine virtual cards vs persisted', () => {
    it('surfaces the current-open weekly slot as overdue and omits the persisted Series head', () => {
      const weeklyHead = baseTask({
        _id: 'weekly_root',
        dueTime: WEEKLY_OVERDUE_SLOT,
        tracking: { trackingIntervals: [{ startAt: Date.UTC(2026, 0, 1, 0, 0, 0) }] },
        recurrence: {
          rrule: 'FREQ=WEEKLY',
          timezone: 'UTC',
          isActive: true,
          rootTaskId: 'weekly_root',
        },
      })

      const backlog = assemble([weeklyHead])

      expect(ids(backlog.overdue)).toEqual([`weekly_root::${WEEKLY_OVERDUE_SLOT}`])
      expect(backlog.overdue[0]?.dueTime).toBe(WEEKLY_OVERDUE_SLOT)
      expect(ids(backlog.dueToday)).toEqual([])
    })

    it('surfaces the current-open daily slot as due today and omits the persisted Series head', () => {
      const dailyHead = baseTask({
        _id: 'daily_root',
        dueTime: Date.UTC(2026, 0, 1, 8, 0, 0),
        tracking: { trackingIntervals: [{ startAt: Date.UTC(2026, 0, 1, 0, 0, 0) }] },
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone: 'UTC',
          isActive: true,
          rootTaskId: 'daily_root',
        },
      })

      const backlog = assemble([dailyHead])

      expect(ids(backlog.overdue)).toEqual([])
      expect(ids(backlog.dueToday)).toEqual([`daily_root::${DAILY_TODAY_SLOT}`])
      expect(backlog.dueToday[0]?.dueTime).toBe(DAILY_TODAY_SLOT)
    })

    it('hides a Karine virtual card by series attention key', () => {
      const dailyHead = baseTask({
        _id: 'daily_root',
        dueTime: Date.UTC(2026, 0, 1, 8, 0, 0),
        tracking: { trackingIntervals: [{ startAt: Date.UTC(2026, 0, 1, 0, 0, 0) }] },
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone: 'UTC',
          isActive: true,
          rootTaskId: 'daily_root',
        },
      })

      const backlog = assemble([dailyHead], {
        hiddenAttentionKeys: new Set(['series:daily_root']),
      })

      expect(ids(backlog.dueToday)).toEqual([])
    })

    it('keeps a Google Event Series as the persisted row with no Virtual occurrence', () => {
      const googleSeries = baseTask({
        _id: 'google_series',
        dueTime: DUE_TODAY,
        googleEvent: { eventId: 'evt_1', calendarId: 'cal_1' },
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone: 'UTC',
          isActive: true,
          rootTaskId: 'google_series',
        },
      })

      const backlog = assemble([googleSeries])

      expect(ids(backlog.dueToday)).toEqual(['google_series'])
      expect(backlog.dueToday[0]?.dueTime).toBe(DUE_TODAY)
      expect(ids(backlog.overdue)).toEqual([])
    })
  })
})
