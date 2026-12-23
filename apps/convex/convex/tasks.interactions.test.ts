import { assert, describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { every, filter, find, map } from 'lodash'
import { DateTime } from 'luxon'
import { normalizeTrackingIntervals } from '@karine/types/series'
import * as productAnalytics from './lib/productAnalytics'
import {
  createInteraction,
  dueTime,
  findOpenTrackingInterval,
  shiftDays,
  timezone,
} from './tasks.interactions.fixture.test'
import { expandPlanningListWithVirtuals } from './lib/virtualOccurrences'
import { isArchivedHabitSeries, isTrackingEnabledForSeries, resolveLiveHead } from './lib/seriesHead'
import { trackingFromDoc } from './lib/taskDoc'
import { archiveForUserInner, markAsCompletedForUserInner } from './lib/taskWrite'

const day = 86_400_000

describe('Interaction — Pause Series', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('create → attach Recurrence → Pause closes Tracking Interval', async () => {
    const session = createInteraction()
    const task = await session.create()
    expect(task.doc.status).toBe('active')
    expect(task.doc.recurrence).toBeUndefined()

    await task.attachRecurrence()
    expect(task.doc.recurrence?.rrule).toBe('FREQ=DAILY')
    expect(task.doc.recurrence?.isActive).not.toBe(false)
    expect(findOpenTrackingInterval(task.doc)).toBeDefined()

    await task.pause()
    expect(task.doc.recurrence?.rrule).toBe('FREQ=DAILY')
    expect(task.doc.recurrence?.isActive).toBe(false)
    expect(task.doc.recurrence?.rootTaskId ?? task.taskId).toBe(task.taskId)

    const intervals = normalizeTrackingIntervals(trackingFromDoc(task.doc))
    const open = findOpenTrackingInterval(task.doc)
    expect(open).toBeUndefined()
    const closed = find(intervals, (interval) => interval.endAt !== undefined)
    expect(closed?.endAt).toBeDefined()
  })

  it('create → attach → pause → re-enable opens Tracking Interval', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.pause()
    await task.reenable()

    expect(task.doc.recurrence?.rrule).toBe('FREQ=DAILY')
    expect(task.doc.recurrence?.isActive).not.toBe(false)
    expect(findOpenTrackingInterval(task.doc)).toBeDefined()
  })

  it('Done then End then Re-attach stays active and listable, not archived', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.complete()
    await task.pause()

    const rootId = task.doc.recurrence?.rootTaskId ?? task.taskId
    expect(isArchivedHabitSeries(session.seriesTasks(rootId))).toBe(false)

    await task.reenable()

    const members = session.seriesTasks(rootId)
    const head = resolveLiveHead(members)
    expect(isArchivedHabitSeries(members)).toBe(false)
    expect(head.status).toBe('active')
    expect(head.recurrence?.isActive).not.toBe(false)
    expect(isTrackingEnabledForSeries(head, members)).toBe(true)
    expect(findOpenTrackingInterval(head)).toBeDefined()
  })

  it('re-enable leaves detached Exception Occurrence inactive', async () => {
    const session = createInteraction()
    const occurrenceDueTime = dueTime + 86_400_000
    const task = await session.create()
    await task.attachRecurrence()

    task.addSeriesMember({
      _id: 'detached_before_pause',
      dueTime: occurrenceDueTime,
      originalOccurrenceDueTime: occurrenceDueTime,
      includeTracking: false,
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone,
        isActive: false,
        rootTaskId: task.taskId,
        previousTaskId: task.taskId,
      },
    })

    await task.pause()
    await task.reenable()

    const detached = session.getTask('detached_before_pause')
    expect(task.doc.recurrence?.isActive).not.toBe(false)
    expect(detached!.recurrence?.isActive).toBe(false)
  })
})

describe('Interaction — Update must not Pause or Re-enable', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('rejects recurrence null (Pause) on an active Karine Series', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await expect(task.update({ recurrence: null })).rejects.toThrow(/pauseForUserInner/i)
  })

  it('rejects isActive false (Pause) on an active Karine Series', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await expect(
      task.update({
        recurrence: {
          rrule: task.doc.recurrence!.rrule!,
          timezone,
          isActive: false,
          rootTaskId: task.doc.recurrence!.rootTaskId,
        },
      }),
    ).rejects.toThrow(/pauseForUserInner/i)
  })

  it('rejects Re-enable via update on a Paused Series', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.pause()
    await expect(
      task.update({
        recurrence: {
          rrule: task.doc.recurrence!.rrule!,
          timezone,
          isActive: true,
          rootTaskId: task.doc.recurrence!.rootTaskId,
        },
      }),
    ).rejects.toThrow(/reenableForUserInner/i)
  })

  it('allows RRULE change on an active Series', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.changeRrule('FREQ=WEEKLY')

    expect(task.doc.recurrence?.rrule).toBe('FREQ=WEEKLY')
    expect(task.doc.recurrence?.isActive).not.toBe(false)
    expect(findOpenTrackingInterval(task.doc)).toBeDefined()
  })

  it('rejects Re-enable via update on a sibling after Pause syncs isActive', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    task.addSeriesMember({ _id: 'series_sibling' })

    await task.pause()
    const sibling = session.getTask('series_sibling')
    expect(sibling!.recurrence?.isActive).toBe(false)

    await expect(
      session.task('series_sibling').update({
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone,
          isActive: true,
          rootTaskId: task.taskId,
        },
      }),
    ).rejects.toThrow(/reenableForUserInner/i)
  })

  it('allows recurrence patch on a detached copy without Re-enable error', async () => {
    const session = createInteraction()
    const occurrenceDueTime = dueTime + 86_400_000
    const task = await session.create()
    await task.attachRecurrence()

    task.addSeriesMember({
      _id: 'detached_occ',
      dueTime: occurrenceDueTime,
      originalOccurrenceDueTime: occurrenceDueTime,
      includeTracking: false,
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone,
        isActive: false,
        rootTaskId: task.taskId,
        previousTaskId: task.taskId,
      },
    })

    await session.task('detached_occ').update({
      recurrence: {
        rrule: task.doc.recurrence!.rrule!,
        timezone,
        isActive: false,
        rootTaskId: task.taskId,
      },
    })
    expect(session.getTask('detached_occ')!.recurrence?.isActive).toBe(false)
  })

  it('rejects Pause via updateAllNext split on an active Series', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    const occurrenceDueTime = dueTime + 86_400_000

    await expect(
      task.update({
        occurrenceDueTime,
        updateAllNext: true,
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone,
          isActive: false,
        },
      }),
    ).rejects.toThrow(/pauseForUserInner/i)
  })

  it('allows RRULE-only patch on paused head while isActive stays false', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.pause()

    await task.update({
      recurrence: {
        rrule: 'FREQ=WEEKLY',
        timezone,
        isActive: false,
        rootTaskId: task.doc.recurrence!.rootTaskId ?? task.taskId,
      },
    })
    expect(task.doc.recurrence?.rrule).toBe('FREQ=WEEKLY')
    expect(task.doc.recurrence?.isActive).toBe(false)
  })

  it('rejects Pause via isActive false on an active Series sibling', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    task.addSeriesMember({ _id: 'active_sibling' })

    await expect(
      session.task('active_sibling').update({
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone,
          isActive: false,
          rootTaskId: task.taskId,
        },
      }),
    ).rejects.toThrow(/pauseForUserInner/i)
  })

  it('rejects Pause via isActive false on a sibling after Pause', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    task.addSeriesMember({ _id: 'paused_sibling' })

    await task.pause()

    await expect(
      session.task('paused_sibling').update({
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone,
          isActive: false,
          rootTaskId: task.taskId,
        },
      }),
    ).rejects.toThrow(/pauseForUserInner/i)
  })

  it('rejects recurrence null on paused head and keeps RRULE', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.pause()
    expect(task.doc.recurrence?.rrule).toBe('FREQ=DAILY')

    await expect(task.update({ recurrence: null })).rejects.toThrow(/Cannot clear Recurrence on a Karine Series/i)

    task.refresh()
    expect(task.doc.recurrence?.rrule).toBe('FREQ=DAILY')
    expect(task.doc.recurrence?.isActive).toBe(false)
  })
})

describe('Interaction — Update rejects on archived or Google Series', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('rejects RRULE change via update on an archived Series', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.archiveSeries()

    await expect(task.changeRrule('FREQ=WEEKLY')).rejects.toThrow(/Habit is archived/)

    task.refresh()
    expect(task.doc.recurrence?.rrule).toBe('FREQ=DAILY')
    expect(task.doc.status).toBe('archived')
  })

  it('rejects recurrence null (Pause) on an archived Series', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.archiveSeries()

    await expect(task.update({ recurrence: null })).rejects.toThrow(/Habit is archived/)

    task.refresh()
    expect(task.doc.recurrence?.rrule).toBe('FREQ=DAILY')
    expect(task.doc.status).toBe('archived')
  })

  it('rejects isActive false (Pause) on an archived Series', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.archiveSeries()

    await expect(
      task.update({
        recurrence: {
          rrule: task.doc.recurrence!.rrule!,
          timezone,
          isActive: false,
          rootTaskId: task.doc.recurrence!.rootTaskId,
        },
      }),
    ).rejects.toThrow(/Habit is archived/)

    task.refresh()
    expect(task.doc.recurrence?.rrule).toBe('FREQ=DAILY')
    expect(task.doc.status).toBe('archived')
  })

  it('rejects Re-enable via update on an archived Series', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.archiveSeries()

    await expect(
      task.update({
        recurrence: {
          rrule: task.doc.recurrence!.rrule!,
          timezone,
          isActive: true,
          rootTaskId: task.doc.recurrence!.rootTaskId,
        },
      }),
    ).rejects.toThrow(/Habit is archived/)

    task.refresh()
    expect(task.doc.status).toBe('archived')
    expect(task.doc.recurrence?.rrule).toBe('FREQ=DAILY')
  })

  it('rejects Pause via update on a Google Series', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.linkGoogleEvent()

    await expect(
      task.update({
        recurrence: {
          rrule: task.doc.recurrence!.rrule!,
          timezone,
          isActive: false,
          rootTaskId: task.doc.recurrence!.rootTaskId,
        },
      }),
    ).rejects.toThrow(/pauseForUserInner/i)

    await expect(task.update({ recurrence: null })).rejects.toThrow(/pauseForUserInner/i)
  })

  it('rejects Re-enable via update on a Google Series', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.pause()
    await task.linkGoogleEvent()

    await expect(
      task.update({
        recurrence: {
          rrule: task.doc.recurrence!.rrule!,
          timezone,
          isActive: true,
          rootTaskId: task.doc.recurrence!.rootTaskId,
        },
      }),
    ).rejects.toThrow(/reenableForUserInner/i)
  })
})

describe('Interaction — create with Recurrence in one write', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('create with Recurrence in one write → RRULE present, isActive not false, Tracking Interval open', async () => {
    const session = createInteraction()
    const task = await session.create({
      recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: true },
    })

    expect(task.doc.recurrence?.rrule).toBe('FREQ=DAILY')
    expect(task.doc.recurrence?.isActive).not.toBe(false)
    expect(findOpenTrackingInterval(task.doc)).toBeDefined()
  })

  it('create with a paused Recurrence → refused, as Pause has its own write', async () => {
    const session = createInteraction()

    await expect(session.create({ recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: false } })).rejects.toThrow(
      'Pause must use pauseForUserInner',
    )
  })
})

describe('Interaction — Archive Paused Series', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('Archive a Paused Series → status archived, RRULE kept, isActive false, Tracking Interval closed', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.pause()
    await task.archive()

    expect(task.doc.status).toBe('archived')
    expect(task.doc.recurrence?.rrule).toBe('FREQ=DAILY')
    expect(task.doc.recurrence?.isActive).toBe(false)
    expect(findOpenTrackingInterval(task.doc)).toBeUndefined()

    const intervals = normalizeTrackingIntervals(trackingFromDoc(task.doc))
    const closed = find(intervals, (interval) => interval.endAt !== undefined)
    expect(closed?.endAt).toBeDefined()
  })
})

describe('Interaction — pause → archive → Re-enable', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('Re-enable after pause → archive rejects Habit is archived', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.pause()
    await task.archive()
    await expect(task.reenable()).rejects.toThrow(/Habit is archived/)
  })
})

describe('Interaction — Pause write rejects', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('Pause on plain Task → Recurrence is not active', async () => {
    const session = createInteraction()
    const task = await session.create()
    await expect(task.pause()).rejects.toThrow(/Recurrence is not active/)
  })

  it('Pause when already paused → already paused', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.pause()
    await expect(task.pause()).rejects.toThrow(/already paused/)
  })

  it('Pause when archived → Habit is archived', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.archiveSeries()
    await expect(task.pause()).rejects.toThrow(/Habit is archived/)
  })

  it('Pause when Google-linked → Google Calendar', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.linkGoogleEvent()
    await expect(task.pause()).rejects.toThrow(/Google Calendar/)
  })
})

describe('Interaction — Re-enable write rejects', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('Re-enable on plain Task → not present', async () => {
    const session = createInteraction()
    const task = await session.create()
    await expect(task.reenable()).rejects.toThrow(/not present/)
  })

  it('Re-enable on active Series → not paused', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await expect(task.reenable()).rejects.toThrow(/not paused/)
  })

  it('Re-enable when archived → Habit is archived', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.archiveSeries()
    await expect(task.reenable()).rejects.toThrow(/Habit is archived/)
  })

  it('Re-enable when Google-linked paused Series → Google Calendar', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    await task.pause()
    await task.linkGoogleEvent()
    await expect(task.reenable()).rejects.toThrow(/Google Calendar/)
  })
})

describe('Interaction — Archive first Task', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('create → attach → Archive first Task (no slot) peels new live head', async () => {
    const session = createInteraction()
    const task = await session.create()
    const rootTaskId = task.taskId
    await task.attachRecurrence()
    const currentSlot = task.doc.dueTime

    await task.archive()

    const archivedRoot = session.getTask(rootTaskId)
    expect(archivedRoot!.status).toBe('archived')
    expect(archivedRoot!.recurrence?.isActive).toBe(false)
    expect(archivedRoot!.recurrence?.rootTaskId ?? rootTaskId).toBe(rootTaskId)

    const liveHead = session.liveHead(rootTaskId)
    expect(liveHead).toBeDefined()
    expect(liveHead!._id).not.toBe(rootTaskId)
    expect(liveHead!.status).toBe('active')
    expect(liveHead!.dueTime).toBeGreaterThan(currentSlot)
    expect(liveHead!.recurrence?.isActive).not.toBe(false)
    expect(liveHead!.recurrence?.rootTaskId).toBe(rootTaskId)
    expect(liveHead!.originalOccurrenceDueTime).toBe(liveHead!.dueTime)
    expect(findOpenTrackingInterval(liveHead!)).toBeDefined()

    expect(archivedRoot!.recurrence?.rrule).toBe('FREQ=DAILY')
    expect(findOpenTrackingInterval(archivedRoot!)).toBeDefined()
  })
})

describe('Interaction — Complete first Task', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('create → attach → Complete first Task (taskId only) peels new live head', async () => {
    const session = createInteraction()
    const task = await session.create()
    const originalRootId = task.taskId
    await task.attachRecurrence()
    const currentSlot = task.doc.dueTime

    const newHead = await task.complete({ headOnly: true })

    const completedRoot = session.getTask(originalRootId)
    expect(completedRoot!.status).toBe('completed')
    expect(completedRoot!.recurrence?.isActive).toBe(false)
    expect(completedRoot!.recurrence?.rootTaskId ?? originalRootId).toBe(originalRootId)

    expect(newHead.status).toBe('active')
    expect(newHead.dueTime).toBeGreaterThan(currentSlot)
    expect(newHead.recurrence?.isActive).not.toBe(false)
    expect(newHead.recurrence?.rootTaskId).toBe(originalRootId)
    expect(newHead.originalOccurrenceDueTime).toBe(newHead.dueTime)
    expect(findOpenTrackingInterval(newHead)).toBeDefined()

    const liveHead = session.liveHead(originalRootId)
    expect(liveHead).toBeDefined()
    expect(liveHead!._id).toBe(newHead._id)
    expect(liveHead!._id).not.toBe(originalRootId)
  })
})

describe('Interaction — Update peeled Series root', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('create → attach → Complete first Task → update peeled root title writes live head', async () => {
    const session = createInteraction()
    const task = await session.create()
    const originalRootId = task.taskId
    await task.attachRecurrence()
    await task.complete({ headOnly: true })

    const liveHead = session.liveHead(originalRootId)
    expect(liveHead).toBeDefined()
    expect(liveHead!._id).not.toBe(originalRootId)

    await task.update({ title: 'Renamed series' })

    expect(session.getTask(originalRootId)!.title).not.toBe('Renamed series')
    expect(session.getTask(liveHead!._id)!.title).toBe('Renamed series')
  })
})

describe('Interaction — Complete Virtual occurrence', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('create → attach → Complete current open slot peels new live head', async () => {
    const session = createInteraction()
    const task = await session.create()
    const originalRootId = task.taskId
    await task.attachRecurrence()
    const currentSlot = task.doc.dueTime

    const newHead = await task.complete({ occurrenceDueTime: currentSlot })

    const completedRoot = session.getTask(originalRootId)
    expect(completedRoot!.status).toBe('completed')
    expect(completedRoot!.recurrence?.isActive).toBe(false)
    expect(completedRoot!.recurrence?.rootTaskId ?? originalRootId).toBe(originalRootId)

    expect(newHead.status).toBe('active')
    expect(newHead.dueTime).toBeGreaterThan(currentSlot)
    expect(newHead.recurrence?.isActive).not.toBe(false)
    expect(newHead.recurrence?.rootTaskId).toBe(originalRootId)
    expect(newHead.originalOccurrenceDueTime).toBe(newHead.dueTime)
    expect(findOpenTrackingInterval(newHead)).toBeDefined()
  })

  it('create → attach → Complete via Virtual id peels new live head', async () => {
    const session = createInteraction()
    const task = await session.create()
    const originalRootId = task.taskId
    await task.attachRecurrence()
    const currentSlot = task.doc.dueTime

    const newHead = await task.complete({ occurrenceDueTime: currentSlot, asVirtualId: true })

    const completedRoot = session.getTask(originalRootId)
    expect(completedRoot!.status).toBe('completed')
    expect(completedRoot!.recurrence?.isActive).toBe(false)
    expect(completedRoot!.recurrence?.rootTaskId ?? originalRootId).toBe(originalRootId)

    expect(newHead.status).toBe('active')
    expect(newHead.dueTime).toBeGreaterThan(currentSlot)
    expect(newHead.recurrence?.isActive).not.toBe(false)
    expect(newHead.recurrence?.rootTaskId).toBe(originalRootId)
    expect(newHead.originalOccurrenceDueTime).toBe(newHead.dueTime)
    expect(findOpenTrackingInterval(newHead)).toBeDefined()
  })

  it('create with past dueTime → attach → Complete later scheduled Virtual materializes completed row', async () => {
    const session = createInteraction()
    const pastDueTime = shiftDays(dueTime, -2)
    const task = await session.create({ dueTime: pastDueTime })
    const originalRootId = task.taskId
    await task.attachRecurrence()
    const slot = shiftDays(pastDueTime, 1)

    const completed = await task.complete({ occurrenceDueTime: slot })

    const head = session.liveHead(originalRootId)
    expect(head!._id).toBe(originalRootId)
    expect(head!.status).toBe('active')
    expect(head!.dueTime).toBe(pastDueTime)

    expect(completed.status).toBe('completed')
    expect(completed.originalOccurrenceDueTime).toBe(slot)
    expect(completed.dueTime).toBe(slot)
    expect(completed.recurrence?.rootTaskId).toBe(originalRootId)
    expect(completed._id).not.toBe(head!._id)

    const headDoc = session.getTask(head!._id)
    expect(headDoc!.recurrence?.exceptionOccurrences).toContain(slot)
  })

  it('ADR-0013 Complete next slot via Virtual id after peel uses original root', async () => {
    const anchor = DateTime.fromObject({ year: 2026, month: 1, day: 10, hour: 9 }, { zone: timezone }).toMillis()
    vi.useFakeTimers()
    vi.setSystemTime(DateTime.fromObject({ year: 2026, month: 1, day: 10, hour: 10 }, { zone: timezone }).toMillis())

    const session = createInteraction()
    const task = await session.create({ dueTime: anchor })
    const originalRootId = task.taskId
    await task.attachRecurrence()

    const newHead = await task.complete({ occurrenceDueTime: anchor })
    const nextSlot = newHead.dueTime
    assert(nextSlot !== undefined)

    vi.setSystemTime(DateTime.fromObject({ year: 2026, month: 1, day: 11, hour: 10 }, { zone: timezone }).toMillis())

    const nextHead = await task.complete({ occurrenceDueTime: nextSlot, asVirtualId: true })

    const completedFirstHead = session.getTask(newHead._id)
    expect(completedFirstHead!.status).toBe('completed')

    expect(nextHead.status).toBe('active')
    expect(nextHead.dueTime).toBeGreaterThan(nextSlot)

    const originalRoot = session.getTask(originalRootId)
    expect(originalRoot!.status).toBe('completed')
  })

  it('Future Virtual Complete rejects when completion window has not started', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    const futureSlot = dueTime + day
    const taskCountBefore = session.ctx._data.tasks.length

    await expect(task.complete({ occurrenceDueTime: futureSlot })).rejects.toThrow(/completion window has not started/i)
    expect(session.ctx._data.tasks.length).toBe(taskCountBefore)
  })

  it('Idempotent Complete of already-materialized Virtual returns same row', async () => {
    const session = createInteraction()
    const pastDueTime = shiftDays(dueTime, -2)
    const task = await session.create({ dueTime: pastDueTime })
    await task.attachRecurrence()
    const slot = shiftDays(pastDueTime, 1)

    const first = await task.complete({ occurrenceDueTime: slot })
    const second = await task.complete({ occurrenceDueTime: slot })

    expect(second._id).toBe(first._id)
    const completedRows = filter(
      session.ctx._data.tasks,
      (t) => t.status === 'completed' && (t.originalOccurrenceDueTime ?? t.dueTime) === slot,
    )
    expect(completedRows).toHaveLength(1)
  })
})

describe('Interaction — Complete stale materialized Occurrence from list checkbox', () => {
  const parisTz = 'Europe/Paris'
  const nowMs = DateTime.fromObject(
    { year: 2026, month: 8, day: 16, hour: 13, minute: 40 },
    { zone: parisTz },
  ).toMillis()
  const rootDue = DateTime.fromObject({ year: 2026, month: 6, day: 13, hour: 10 }, { zone: parisTz }).toMillis()
  const jul19Due = DateTime.fromObject({ year: 2026, month: 7, day: 19, hour: 2 }, { zone: parisTz }).toMillis()
  const jul26Due = DateTime.fromObject({ year: 2026, month: 7, day: 26, hour: 2 }, { zone: parisTz }).toMillis()

  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
    vi.useFakeTimers()
    vi.setSystemTime(nowMs)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('list-checkbox Complete on stale July Occurrence does not archive whole weekly Series', async () => {
    const session = createInteraction()
    const task = await session.create({ dueTime: rootDue })
    const originalRootId = task.taskId
    await task.attachRecurrence('FREQ=WEEKLY')
    await task.update({
      recurrence: {
        rrule: 'FREQ=WEEKLY',
        timezone: parisTz,
        isActive: true,
        rootTaskId: originalRootId,
      },
    })

    task.addSeriesMember({
      _id: 'occ_jul19',
      dueTime: jul19Due,
      originalOccurrenceDueTime: jul19Due,
      recurrence: {
        rrule: 'FREQ=WEEKLY',
        timezone: parisTz,
        isActive: true,
        rootTaskId: originalRootId,
        previousTaskId: originalRootId,
      },
    })
    task.addSeriesMember({
      _id: 'occ_jul26',
      dueTime: jul26Due,
      originalOccurrenceDueTime: jul26Due,
      recurrence: {
        rrule: 'FREQ=WEEKLY',
        timezone: parisTz,
        isActive: true,
        rootTaskId: originalRootId,
        previousTaskId: 'occ_jul19',
      },
    })

    await markAsCompletedForUserInner(session.ctx as any, session.user, { taskId: 'occ_jul19' })

    const seriesTasks = session.seriesTasks(originalRootId)
    const occJul19 = find(seriesTasks, (t) => t._id === 'occ_jul19')
    expect(occJul19?.status).toBe('completed')
    expect(occJul19?.originalOccurrenceDueTime ?? occJul19?.dueTime).toBe(jul19Due)

    const occJul26 = find(seriesTasks, (t) => t._id === 'occ_jul26')
    expect(occJul26?.status).toBe('active')
    expect(occJul26?.recurrence?.isActive).not.toBe(false)
    expect(occJul26?.recurrence?.exceptionOccurrences).toContain(jul19Due)

    const root = find(seriesTasks, (t) => t._id === originalRootId)
    expect(root?.status).not.toBe('completed')

    expect(isArchivedHabitSeries(seriesTasks)).toBe(false)
    expect(every(seriesTasks, (t) => t.status === 'archived')).toBe(false)
  })
})

describe('Interaction — Archive stale materialized Occurrence from edit-panel trash', () => {
  const parisTz = 'Europe/Paris'
  const nowMs = DateTime.fromObject(
    { year: 2026, month: 8, day: 16, hour: 13, minute: 40 },
    { zone: parisTz },
  ).toMillis()
  const rootDue = DateTime.fromObject({ year: 2026, month: 6, day: 13, hour: 10 }, { zone: parisTz }).toMillis()
  const jul19Due = DateTime.fromObject({ year: 2026, month: 7, day: 19, hour: 2 }, { zone: parisTz }).toMillis()
  const jul26Due = DateTime.fromObject({ year: 2026, month: 7, day: 26, hour: 2 }, { zone: parisTz }).toMillis()

  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
    vi.useFakeTimers()
    vi.setSystemTime(nowMs)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('edit-panel trash on stale July Occurrence does not archive whole weekly Series', async () => {
    const session = createInteraction()
    const task = await session.create({ dueTime: rootDue })
    const originalRootId = task.taskId
    await task.attachRecurrence('FREQ=WEEKLY')
    await task.update({
      recurrence: {
        rrule: 'FREQ=WEEKLY',
        timezone: parisTz,
        isActive: true,
        rootTaskId: originalRootId,
      },
    })

    task.addSeriesMember({
      _id: 'occ_jul19',
      dueTime: jul19Due,
      originalOccurrenceDueTime: jul19Due,
      recurrence: {
        rrule: 'FREQ=WEEKLY',
        timezone: parisTz,
        isActive: true,
        rootTaskId: originalRootId,
        previousTaskId: originalRootId,
      },
    })
    task.addSeriesMember({
      _id: 'occ_jul26',
      dueTime: jul26Due,
      originalOccurrenceDueTime: jul26Due,
      recurrence: {
        rrule: 'FREQ=WEEKLY',
        timezone: parisTz,
        isActive: true,
        rootTaskId: originalRootId,
        previousTaskId: 'occ_jul19',
      },
    })

    await archiveForUserInner(session.ctx as any, session.user, { taskId: 'occ_jul19' })

    const seriesTasks = session.seriesTasks(originalRootId)
    const occJul19 = find(seriesTasks, (t) => t._id === 'occ_jul19')
    expect(occJul19?.status).toBe('archived')
    expect(occJul19?.originalOccurrenceDueTime ?? occJul19?.dueTime).toBe(jul19Due)

    expect(isArchivedHabitSeries(seriesTasks)).toBe(false)

    const activeWithLiveRecurrence = filter(
      seriesTasks,
      (t) => t.status === 'active' && t.recurrence?.isActive !== false,
    )
    expect(activeWithLiveRecurrence.length).toBeGreaterThan(0)

    const occJul26 = find(seriesTasks, (t) => t._id === 'occ_jul26')
    expect(occJul26?.status).toBe('active')
    expect(occJul26?.recurrence?.isActive).not.toBe(false)
    expect(occJul26?.recurrence?.exceptionOccurrences).toContain(jul19Due)

    const root = find(seriesTasks, (t) => t._id === originalRootId)
    expect(root?.status).not.toBe('archived')

    expect(every(seriesTasks, (t) => t.status === 'archived')).toBe(false)

    const windowStart = DateTime.fromObject({ year: 2026, month: 8, day: 16 }, { zone: parisTz })
      .startOf('day')
      .toMillis()
    const windowEnd = DateTime.fromObject({ year: 2026, month: 8, day: 16 }, { zone: parisTz })
      .startOf('day')
      .plus({ days: 31 })
      .toMillis()
    const activePersisted = filter(seriesTasks, (t) => t.status === 'active')
    const planningCards = expandPlanningListWithVirtuals({
      allTasks: seriesTasks,
      persisted: activePersisted,
      windowStart,
      windowEnd,
      nowMs,
    })
    expect(planningCards.some((task) => (task.originalOccurrenceDueTime ?? task.dueTime) === jul19Due)).toBe(false)
  })
})

describe('Interaction — Archive Virtual occurrence', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('create → attach → Archive this future Virtual materializes archived row', async () => {
    const session = createInteraction()
    const task = await session.create()
    const originalRootId = task.taskId
    await task.attachRecurrence()
    const futureSlot = dueTime + day

    const archived = await task.archiveOccurrence(futureSlot)

    const head = session.liveHead(originalRootId)
    expect(head!.status).toBe('active')
    expect(head!.recurrence?.isActive).not.toBe(false)

    expect(archived.status).toBe('archived')
    expect(archived.originalOccurrenceDueTime ?? archived.dueTime).toBe(futureSlot)
    expect(archived.recurrence?.rootTaskId ?? originalRootId).toBe(originalRootId)

    const headDoc = session.getTask(head!._id)
    expect(headDoc!.recurrence?.exceptionOccurrences).toContain(futureSlot)
  })

  it('create → attach → Archive future Virtual via Virtual id materializes archived row', async () => {
    const session = createInteraction()
    const task = await session.create()
    const originalRootId = task.taskId
    await task.attachRecurrence()
    const futureSlot = dueTime + day

    const archived = await task.archiveOccurrence(futureSlot, { asVirtualId: true })

    const head = session.liveHead(originalRootId)
    expect(head!.status).toBe('active')
    expect(head!.recurrence?.isActive).not.toBe(false)

    expect(archived.status).toBe('archived')
    expect(archived.originalOccurrenceDueTime ?? archived.dueTime).toBe(futureSlot)
    expect(archived.recurrence?.rootTaskId ?? originalRootId).toBe(originalRootId)

    const headDoc = session.getTask(head!._id)
    expect(headDoc!.recurrence?.exceptionOccurrences).toContain(futureSlot)
  })

  it('ADR-0013 Archive later Virtual via original root id after peel', async () => {
    const session = createInteraction()
    const task = await session.create()
    const originalRootId = task.taskId
    await task.attachRecurrence()

    const newHead = await task.complete({ occurrenceDueTime: task.doc.dueTime })
    assert(newHead.dueTime !== undefined)
    const laterSlot = newHead.dueTime + day

    const archived = await task.archiveOccurrence(laterSlot, { asVirtualId: true })

    expect(archived.status).toBe('archived')
    expect(archived.originalOccurrenceDueTime ?? archived.dueTime).toBe(laterSlot)

    const liveHead = session.liveHead(originalRootId)
    expect(liveHead!.status).toBe('active')
    expect(liveHead!._id).toBe(newHead._id)
    expect(liveHead!.recurrence?.exceptionOccurrences).toContain(laterSlot)
    expect(liveHead!.recurrence?.rootTaskId).toBe(originalRootId)
  })

  it('This and following Archive from Virtual pivot caps endAt and archives later members', async () => {
    const session = createInteraction()
    const task = await session.create()
    const originalRootId = task.taskId
    await task.attachRecurrence()
    const pivot = dueTime

    task.addSeriesMember({
      _id: 'future_member',
      dueTime: dueTime + day,
    })

    await task.archiveOccurrence(pivot, { allNext: true })

    const root = session.getTask(originalRootId)
    expect(root!.recurrence?.endAt).toBe(pivot - 1)
    expect(root!.status).toBe('archived')

    const archivedPivot = find(
      session.seriesTasks(originalRootId),
      (t) => t.status === 'archived' && (t.originalOccurrenceDueTime ?? t.dueTime) === pivot,
    )
    expect(archivedPivot).toBeDefined()

    const writeHead = session.getTask('future_member')
    expect(writeHead!.recurrence?.exceptionOccurrences).toContain(pivot)
    expect(writeHead!.status).toBe('archived')

    expect(session.liveHead(originalRootId)).toBeUndefined()
  })

  it('Idempotent Archive of same Virtual slot returns existing archived row', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()
    const futureSlot = dueTime + day

    const first = await task.archiveOccurrence(futureSlot)
    const second = await task.archiveOccurrence(futureSlot)

    expect(second._id).toBe(first._id)
    const archivedRows = filter(
      session.ctx._data.tasks,
      (t) => t.status === 'archived' && (t.originalOccurrenceDueTime ?? t.dueTime) === futureSlot,
    )
    expect(archivedRows).toHaveLength(1)
  })
})

describe('Interaction — Delete this Occurrence', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('create → attach → Complete a past Virtual → Delete this Occurrence excepts the Slot and deletes the Materialized row', async () => {
    const session = createInteraction()
    const pastDueTime = shiftDays(dueTime, -2)
    const task = await session.create({ dueTime: pastDueTime })
    const originalRootId = task.taskId
    await task.attachRecurrence()
    const slot = shiftDays(pastDueTime, 1)

    const completed = await task.complete({ occurrenceDueTime: slot })
    expect(session.getTask(completed._id)).toBeDefined()
    expect(completed.status).toBe('completed')

    await task.deleteOccurrence(slot)

    const head = session.liveHead(originalRootId)
    expect(head).toBeDefined()
    expect(head!._id).toBe(originalRootId)
    expect(head!.status).toBe('active')
    expect(head!.recurrence?.exceptionOccurrences).toContain(slot)
    expect(session.getTask(completed._id)).toBeNull()
  })
})

describe('Interaction — Update clearing dueTime on an active Series', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('throws recurrence requires a dueTime — the production tasks:updateForCurrentUser payload', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()

    await expect(task.update({ dueTime: null })).rejects.toThrow('recurrence requires a dueTime')
  })

  it('clears the due and the repeat in one write', async () => {
    const session = createInteraction()
    const task = await session.create()
    await task.attachRecurrence()

    await task.update({ dueTime: null, recurrence: null })

    expect(task.doc.dueTime).toBeUndefined()
    expect(task.doc.recurrence).toBeUndefined()
  })
})

describe('Interaction — Series links on update', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('ignores a client rootTaskId that points at another Series', async () => {
    const session = createInteraction()
    const victim = await session.create({ title: 'Victim series' })
    await victim.attachRecurrence()
    const attacker = await session.create({ title: 'Grafted' })

    await attacker.update({
      recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: true, rootTaskId: victim.taskId },
    })

    expect(attacker.doc.recurrence?.rootTaskId).not.toBe(victim.taskId)
    expect(map(session.seriesTasks(victim.taskId), '_id')).not.toContain(attacker.taskId)
  })

  it('keeps the stored rootTaskId when a client sends a different one', async () => {
    const session = createInteraction()
    const other = await session.create({ title: 'Other series' })
    await other.attachRecurrence()
    const task = await session.create({
      recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: true },
    })
    const storedRoot = task.doc.recurrence?.rootTaskId

    await task.update({
      recurrence: { rrule: 'FREQ=WEEKLY', timezone, isActive: true, rootTaskId: other.taskId },
    })

    expect(task.doc.recurrence?.rootTaskId).toBe(storedRoot)
    expect(task.doc.recurrence?.rrule).toContain('WEEKLY')
  })
})
