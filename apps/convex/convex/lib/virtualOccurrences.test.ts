import { describe, expect, it } from 'vitest'
import { filter, find } from 'lodash'
import { DateTime } from 'luxon'
import { enumerateSlots, resolveCurrentOpenSlot } from './slotTimeline'
import { resolveLiveHead } from './seriesHead'
import {
  buildKarineOwnedCatchUpSlotCards,
  expandCatchUpBacklogWithKarineSlots,
  expandPlanningListWithVirtuals,
} from './virtualOccurrences'
import type { ConvexTaskDoc } from './taskDoc'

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

describe('expandPlanningListWithVirtuals', () => {
  const nowMs = DateTime.fromObject({ year: 2026, month: 3, day: 15, hour: 12 }, { zone: timezone }).toMillis()
  const windowStart = DateTime.fromObject({ year: 2026, month: 3, day: 1 }, { zone: timezone }).toMillis()
  const windowEnd = DateTime.fromObject({ year: 2026, month: 4, day: 1 }, { zone: timezone }).toMillis()

  it('keeps undated Karine recurring root when no planning slot cards can be built', () => {
    const undatedRoot = baseHeadTask({
      dueTime: undefined,
    })

    const expanded = expandPlanningListWithVirtuals({
      allTasks: [undatedRoot],
      persisted: [undatedRoot],
      windowStart,
      windowEnd,
      nowMs,
    })

    expect(expanded.some((task) => task._id === 'habit_root')).toBe(true)
  })

  it('excludes dated Karine recurring root from persisted when replacement slot cards exist', () => {
    const datedRoot = baseHeadTask()

    const expanded = expandPlanningListWithVirtuals({
      allTasks: [datedRoot],
      persisted: [datedRoot],
      windowStart,
      windowEnd,
      nowMs,
    })

    expect(expanded.some((task) => task._id === 'habit_root')).toBe(false)
    expect(expanded.some((task) => task._id.startsWith('habit_root::'))).toBe(true)
  })

  it('excludes persisted peeled live head and surfaces virtual from live head metadata', () => {
    const trackingStartAt = DateTime.fromObject({ year: 2026, month: 3, day: 1 }, { zone: timezone }).toMillis()
    const rootDue = DateTime.fromObject({ year: 2026, month: 3, day: 1, hour: 7 }, { zone: timezone }).toMillis()
    const liveHeadDue = DateTime.fromObject({ year: 2026, month: 3, day: 15, hour: 7 }, { zone: timezone }).toMillis()
    const testNowMs = DateTime.fromObject({ year: 2026, month: 3, day: 15, hour: 12 }, { zone: timezone }).toMillis()

    const completedRoot = baseHeadTask({
      title: 'Morning run',
      status: 'completed',
      dueTime: rootDue,
      completedAt: rootDue,
      tracking: { trackingIntervals: [{ startAt: trackingStartAt }] },
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone,
        isActive: false,
        rootTaskId: 'habit_root',
      },
    })

    const peeledLiveHead = baseHeadTask({
      _id: 'habit_next',
      title: 'Morning run (live)',
      status: 'active',
      dueTime: liveHeadDue,
      originalOccurrenceDueTime: liveHeadDue,
      tracking: { trackingIntervals: [{ startAt: trackingStartAt }] },
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone,
        isActive: true,
        rootTaskId: 'habit_root',
        previousTaskId: 'habit_root',
      },
    })

    const allTasks = [completedRoot, peeledLiveHead]
    const persisted = [peeledLiveHead]
    const activeOnly = (task: ConvexTaskDoc) => task.status === 'active'

    const expanded = expandPlanningListWithVirtuals({
      allTasks,
      persisted,
      windowStart,
      windowEnd,
      nowMs: testNowMs,
      baseFilter: activeOnly,
    })

    expect(expanded.some((task) => task._id === 'habit_next')).toBe(false)

    const currentSlot = resolveCurrentOpenSlot({
      headTask: peeledLiveHead,
      seriesTasks: allTasks,
      habit: peeledLiveHead.tracking!,
      nowMs: testNowMs,
    })
    expect(currentSlot).not.toBeNull()

    const virtualCard = find(expanded, (task) => task._id === `habit_root::${currentSlot!.occurrenceDueTime}`)
    expect(virtualCard).toBeDefined()
    expect(virtualCard!.title).toBe('Morning run (live)')
  })

  it('does not expand Google Event Series into virtual occurrence cards', () => {
    const googleHead = baseHeadTask({
      googleEvent: { eventId: 'evt_1', calendarId: 'cal_1' },
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone,
        isActive: true,
        rootTaskId: 'habit_root',
      },
    })

    const expanded = expandPlanningListWithVirtuals({
      allTasks: [googleHead],
      persisted: [googleHead],
      windowStart,
      windowEnd,
      nowMs,
    })

    expect(expanded.some((task) => task._id.startsWith('habit_root::'))).toBe(false)
    expect(expanded.some((task) => task._id === 'habit_root')).toBe(true)
  })

  it('includes today virtual when due at midnight and tracking starts later same day', () => {
    const todayMidnight = DateTime.fromObject({ year: 2026, month: 3, day: 15 }, { zone: timezone })
      .startOf('day')
      .toMillis()
    const attachAfternoon = DateTime.fromObject(
      { year: 2026, month: 3, day: 15, hour: 14 },
      { zone: timezone },
    ).toMillis()
    const planningWindowStart = todayMidnight
    const planningWindowEnd = DateTime.fromObject({ year: 2026, month: 3, day: 22 }, { zone: timezone })
      .startOf('day')
      .toMillis()
    const root = baseHeadTask({
      dueTime: todayMidnight,
      tracking: { trackingIntervals: [{ startAt: attachAfternoon }] },
    })

    const expanded = expandPlanningListWithVirtuals({
      allTasks: [root],
      persisted: [root],
      windowStart: planningWindowStart,
      windowEnd: planningWindowEnd,
      nowMs: attachAfternoon,
    })

    expect(expanded.some((task) => task.dueTime === todayMidnight)).toBe(true)
    expect(expanded.some((task) => task._id === 'habit_root')).toBe(false)
  })

  it('includes the first slot when the series starts in the future', () => {
    const createdAt = DateTime.fromObject({ year: 2026, month: 3, day: 15, hour: 12 }, { zone: timezone }).toMillis()
    const tomorrowMorning = DateTime.fromObject(
      { year: 2026, month: 3, day: 16, hour: 7 },
      { zone: timezone },
    ).toMillis()
    const planningWindowStart = DateTime.fromMillis(createdAt, { zone: timezone }).startOf('day').toMillis()
    const planningWindowEnd = DateTime.fromObject({ year: 2026, month: 3, day: 23 }, { zone: timezone })
      .startOf('day')
      .toMillis()
    const root = baseHeadTask({
      dueTime: tomorrowMorning,
      tracking: { trackingIntervals: [{ startAt: createdAt }] },
    })

    const expanded = expandPlanningListWithVirtuals({
      allTasks: [root],
      persisted: [root],
      windowStart: planningWindowStart,
      windowEnd: planningWindowEnd,
      nowMs: createdAt,
    })

    expect(filter(expanded, (task) => task.dueTime === tomorrowMorning)).toHaveLength(1)
    expect(expanded.some((task) => task._id === 'habit_root')).toBe(false)
  })

  it('does not mark pre-interval slot as missed after its check-in window closes', () => {
    const todayMidnight = DateTime.fromObject({ year: 2026, month: 3, day: 15 }, { zone: timezone })
      .startOf('day')
      .toMillis()
    const attachAfternoon = DateTime.fromObject(
      { year: 2026, month: 3, day: 15, hour: 14 },
      { zone: timezone },
    ).toMillis()
    const afterWindowCloses = DateTime.fromObject(
      { year: 2026, month: 3, day: 16, hour: 0, minute: 1 },
      { zone: timezone },
    ).toMillis()
    const headTask = baseHeadTask({
      dueTime: todayMidnight,
      tracking: { trackingIntervals: [{ startAt: attachAfternoon }] },
    })
    const windowStart = DateTime.fromObject({ year: 2026, month: 3, day: 15 }, { zone: timezone })
      .startOf('day')
      .toMillis()
    const windowEnd = DateTime.fromObject({ year: 2026, month: 3, day: 17 }, { zone: timezone })
      .startOf('day')
      .toMillis()

    const slots = enumerateSlots({
      headTask,
      seriesTasks: [headTask],
      habit: headTask.tracking!,
      windowStart,
      windowEnd,
      nowMs: afterWindowCloses,
    })

    const todaySlot = slots.find((slot) => slot.occurrenceDueTime === todayMidnight)
    expect(todaySlot).toBeUndefined()
  })

  it('does not surface multiple overdue persisted Series members for weekly Maintain Garden regression', () => {
    const parisTz = 'Europe/Paris'
    const nowMs = DateTime.fromObject(
      { year: 2026, month: 8, day: 16, hour: 13, minute: 40 },
      { zone: parisTz },
    ).toMillis()
    const windowStart = DateTime.fromObject({ year: 2026, month: 8, day: 16 }, { zone: parisTz })
      .startOf('day')
      .toMillis()
    const windowEnd = DateTime.fromObject({ year: 2026, month: 8, day: 16 }, { zone: parisTz })
      .startOf('day')
      .plus({ days: 31 })
      .toMillis()
    const rootDue = DateTime.fromObject({ year: 2026, month: 6, day: 13, hour: 10 }, { zone: parisTz }).toMillis()
    const trackingStartAt = DateTime.fromObject({ year: 2026, month: 6, day: 9 }, { zone: parisTz }).toMillis()
    const jul19Due = DateTime.fromObject({ year: 2026, month: 7, day: 19, hour: 2 }, { zone: parisTz }).toMillis()
    const jul26Due = DateTime.fromObject({ year: 2026, month: 7, day: 26, hour: 2 }, { zone: parisTz }).toMillis()
    const recurrence = {
      rrule: 'FREQ=WEEKLY',
      timezone: parisTz,
      isActive: true,
      rootTaskId: 'habit_root',
    }
    const habitRoot = baseHeadTask({
      _id: 'habit_root',
      dueTime: rootDue,
      tracking: { trackingIntervals: [{ startAt: trackingStartAt }] },
      recurrence,
    })
    const occJul19: ConvexTaskDoc = {
      ...habitRoot,
      _id: 'occ_jul19',
      dueTime: jul19Due,
      originalOccurrenceDueTime: jul19Due,
      recurrence: {
        ...recurrence,
        previousTaskId: 'habit_root',
      },
    }
    const occJul26: ConvexTaskDoc = {
      ...habitRoot,
      _id: 'occ_jul26',
      dueTime: jul26Due,
      originalOccurrenceDueTime: jul26Due,
      recurrence: {
        ...recurrence,
        previousTaskId: 'occ_jul19',
      },
    }
    const allTasks = [habitRoot, occJul19, occJul26]

    const expanded = expandPlanningListWithVirtuals({
      allTasks,
      persisted: allTasks,
      windowStart,
      windowEnd,
      nowMs,
    })

    expect(expanded.some((task) => task._id === 'habit_root')).toBe(false)
    expect(expanded.some((task) => task._id === 'occ_jul19')).toBe(false)
    expect(expanded.some((task) => task._id === 'occ_jul26')).toBe(false)

    const overdueCards = filter(expanded, (task) => {
      const rootId = task.recurrence?.rootTaskId ?? task._id
      if (rootId !== 'habit_root' && !task._id.startsWith('habit_root::')) return false
      return typeof task.dueTime === 'number' && task.dueTime < windowStart
    })
    expect(overdueCards.length).toBeLessThanOrEqual(1)

    const liveHead = resolveLiveHead(allTasks)
    const currentSlot = resolveCurrentOpenSlot({
      headTask: liveHead,
      seriesTasks: allTasks,
      habit: habitRoot.tracking!,
      nowMs,
    })
    if (currentSlot && overdueCards.length === 1) {
      expect(overdueCards[0].dueTime).toBe(currentSlot.occurrenceDueTime)
    }
  })
})

describe('buildKarineOwnedCatchUpSlotCards', () => {
  it('omits excepted overdue slots', () => {
    const trackingStartAt = DateTime.fromObject(
      { year: 2026, month: 3, day: 12, hour: 8 },
      { zone: timezone },
    ).toMillis()
    const slot9 = DateTime.fromObject({ year: 2026, month: 3, day: 12, hour: 9 }, { zone: timezone }).toMillis()
    const slot10 = DateTime.fromObject({ year: 2026, month: 3, day: 12, hour: 10 }, { zone: timezone }).toMillis()
    const nowMs = DateTime.fromObject(
      { year: 2026, month: 3, day: 12, hour: 10, minute: 30 },
      { zone: timezone },
    ).toMillis()
    const startOfToday = DateTime.fromObject({ year: 2026, month: 3, day: 12, hour: 0 }, { zone: timezone }).toMillis()
    const startOfTomorrow = DateTime.fromObject(
      { year: 2026, month: 3, day: 13, hour: 0 },
      { zone: timezone },
    ).toMillis()
    const headTask = baseHeadTask({
      dueTime: slot9,
      tracking: { trackingIntervals: [{ startAt: trackingStartAt }] },
      recurrence: {
        rrule: 'FREQ=HOURLY;INTERVAL=1',
        timezone,
        isActive: true,
        rootTaskId: 'habit_root',
        exceptionOccurrences: [slot9],
      },
    })

    const cards = buildKarineOwnedCatchUpSlotCards({
      seriesHeads: [headTask],
      seriesTasksByRoot: new Map([[String(headTask._id), [headTask]]]),
      startOfToday,
      startOfTomorrow,
      nowMs,
    })

    expect(cards).toHaveLength(1)
    expect(cards[0].dueTime).toBe(slot10)
  })
})

describe('expandCatchUpBacklogWithKarineSlots', () => {
  it('builds Karine slot cards from templates and excludes matching persisted rows', () => {
    const trackingStartAt = DateTime.fromObject({ year: 2026, month: 3, day: 10 }, { zone: timezone }).toMillis()
    const slot8 = DateTime.fromObject({ year: 2026, month: 3, day: 12, hour: 8 }, { zone: timezone }).toMillis()
    const nowMs = DateTime.fromObject({ year: 2026, month: 3, day: 12, hour: 10 }, { zone: timezone }).toMillis()
    const startOfToday = DateTime.fromObject({ year: 2026, month: 3, day: 12 }, { zone: timezone })
      .startOf('day')
      .toMillis()
    const startOfTomorrow = DateTime.fromObject({ year: 2026, month: 3, day: 13 }, { zone: timezone })
      .startOf('day')
      .toMillis()

    const karineHead = baseHeadTask({
      dueTime: slot8,
      tracking: { trackingIntervals: [{ startAt: trackingStartAt }] },
    })
    const plainOverdue: ConvexTaskDoc = {
      _id: 'plain_overdue',
      title: 'Plain overdue',
      status: 'active',
      ownerId: 'user_1',
      teamId: 'team_1',
      dueTime: slot8,
    }

    const { karineCards, excludeKarinePersisted } = expandCatchUpBacklogWithKarineSlots({
      recurringTemplates: [karineHead],
      allTasks: [karineHead, plainOverdue],
      startOfToday,
      startOfTomorrow,
      nowMs,
    })

    expect(karineCards).toHaveLength(1)
    expect(karineCards[0]._id).toBe(`habit_root::${karineCards[0].dueTime}`)

    const merged = excludeKarinePersisted([karineHead, plainOverdue])
    expect(merged.some((task) => task._id === 'habit_root')).toBe(false)
    expect(merged.some((task) => task._id === 'plain_overdue')).toBe(true)
  })
})
