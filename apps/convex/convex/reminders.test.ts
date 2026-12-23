import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { find, map } from 'lodash'
import type { RecurrenceAttach } from '@karine/types/series'
import * as productAnalytics from './lib/productAnalytics'
import { createInteraction, createMultiTableMockCtx } from './tasks.interactions.fixture.test'
import { createHabit, listHabitLedger } from './lib/habitLedger'
import { linkTaskToHabit, setHabitLinkCounting } from './lib/habitLinks'
import {
  MAX_ARMED_REMINDERS_PER_USER,
  MAX_REMINDERS_PER_OWNER,
  claimDueReminders,
  createTaskReminder,
  createTaskReminderAt,
  listTaskReminders,
  removeReminder,
  updateReminder,
  updateTaskReminderAt,
} from './lib/reminders'
import {
  createForUserInner,
  markAsCompletedForUserInner,
  uncompleteForUserInner,
  updateForUserInner,
} from './lib/taskWrite'

const TZ = 'Africa/Tunis'
const TUE_NOON = Date.UTC(2026, 2, 3, 11, 0)
const TUE_17_00 = Date.UTC(2026, 2, 3, 16, 0)
const WED_17_00 = Date.UTC(2026, 2, 4, 16, 0)
const THU_17_00 = Date.UTC(2026, 2, 5, 16, 0)
const WED_07_00 = Date.UTC(2026, 2, 4, 6, 0)

const atFiveEveryDay = { hour: 17, minute: 0, days: { kind: 'every_day' as const }, timezone: TZ }

const householdSession = () => {
  const session = createInteraction()
  const member = { _id: 'user_2', clerkId: 'clerk_user_2' }
  session.ctx._data.users.push(member)
  session.ctx._data.teams[0] = { ...session.ctx._data.teams[0], memberIds: ['user_1', 'user_2'] }
  return { ...session, member: member as any }
}

describe('Task Reminder configure', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('Owner adds two Reminders at 17:00; a List member sees none and cannot add one', async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any

    const first = await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON)
    const second = await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON)

    const ownerRows = await listTaskReminders(ctx, session.user, task.taskId)
    expect(map(ownerRows, '_id')).toEqual([first, second])
    expect(ownerRows[0]).toEqual({
      _id: first,
      hour: 17,
      minute: 0,
      days: { kind: 'every_day' },
      at: TUE_17_00,
      untilDone: true,
    })
    expect(session.ctx._data.reminders[0].nextFireAt).toBe(TUE_17_00)

    expect(await listTaskReminders(ctx, session.member, task.taskId)).toEqual([])
    await expect(
      createTaskReminder(ctx, session.member, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON),
    ).rejects.toThrow()
    await expect(
      updateReminder(ctx, session.member, { reminderId: first, ...atFiveEveryDay, hour: 9 }, TUE_NOON),
    ).rejects.toThrow()
    await expect(removeReminder(ctx, session.member, first)).rejects.toThrow()
    expect(await listTaskReminders(ctx, session.user, task.taskId)).toHaveLength(2)
  })

  it('lists Reminders by their next ring, and Owner edits and removes them', async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any

    const evening = await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON)
    const morning = await createTaskReminder(
      ctx,
      session.user,
      { taskId: task.taskId, ...atFiveEveryDay, hour: 8 },
      TUE_NOON,
    )
    expect(map(await listTaskReminders(ctx, session.user, task.taskId), '_id')).toEqual([evening, morning])

    await updateReminder(
      ctx,
      session.user,
      { reminderId: evening, ...atFiveEveryDay, hour: 7, days: { kind: 'weekdays', days: [3, 1] } },
      TUE_NOON,
    )
    expect(await listTaskReminders(ctx, session.user, task.taskId)).toEqual([
      { _id: evening, hour: 7, minute: 0, days: { kind: 'weekdays', days: [1, 3] }, at: WED_07_00, untilDone: true },
      { _id: morning, hour: 8, minute: 0, days: { kind: 'every_day' }, at: WED_07_00 + 3_600_000, untilDone: true },
    ])

    await removeReminder(ctx, session.user, morning)
    expect(map(await listTaskReminders(ctx, session.user, task.taskId), '_id')).toEqual([evening])
  })

  it('lists no Reminders for a hard-deleted Task, and refuses to add one', async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON)

    ctx._data.tasks = ctx._data.tasks.filter((row: { _id: string }) => row._id !== task.taskId)

    expect(await listTaskReminders(ctx, session.user, task.taskId)).toEqual([])
    await expect(
      createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON),
    ).rejects.toThrow('Task not found')
  })

  it('rejects a weekdays Reminder with no weekday', async () => {
    const session = householdSession()
    const task = await session.create()

    await expect(
      createTaskReminder(
        session.ctx as any,
        session.user,
        { taskId: task.taskId, ...atFiveEveryDay, days: { kind: 'weekdays', days: [] } },
        TUE_NOON,
      ),
    ).rejects.toThrow()
    expect(await listTaskReminders(session.ctx as any, session.user, task.taskId)).toEqual([])
  })
})

describe('Task Reminder fire', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it('rings once at 17:00 on an open Task, then again at the next 17:00', async () => {
    const session = householdSession()
    const task = await session.create({ title: 'Take the bins out' })
    const ctx = session.ctx as any
    const reminderId = await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON)

    expect(await claimDueReminders(ctx, TUE_17_00 - 60_000)).toEqual([])
    expect(await claimDueReminders(ctx, TUE_17_00)).toEqual([
      {
        kind: 'task',
        reminderId,
        headTaskId: task.taskId,
        title: 'Take the bins out',
        teamId: 'team_a',
        ownerId: 'user_1',
      },
    ])
    expect(await claimDueReminders(ctx, TUE_17_00)).toEqual([])
    expect(map(await claimDueReminders(ctx, WED_17_00), 'reminderId')).toEqual([reminderId])
  })

  it('two Reminders at the same clock ring twice', async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON)

    expect(await claimDueReminders(ctx, TUE_17_00)).toHaveLength(2)
  })

  it('a missed ring rings once late and skips ahead without a catch-up storm', async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON)

    expect(await claimDueReminders(ctx, THU_17_00 + 60_000)).toHaveLength(1)
    expect(await claimDueReminders(ctx, THU_17_00 + 60_000)).toEqual([])
    expect(session.ctx._data.reminders[0].nextFireAt).toBe(THU_17_00 + 86_400_000)
  })

  it('stays quiet while the Task is Complete and rings again after Uncomplete', async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON)

    await task.complete()
    expect(await claimDueReminders(ctx, TUE_17_00)).toEqual([])

    await uncompleteForUserInner(ctx, session.user, { taskId: task.taskId })
    expect(await claimDueReminders(ctx, WED_17_00)).toHaveLength(1)
  })

  it('stays quiet while the Task is archived', async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON)

    await task.archive()
    expect(await claimDueReminders(ctx, TUE_17_00)).toEqual([])
    expect(session.ctx._data.reminders).toHaveLength(1)
  })

  it('a Reminder set on a Series occurrence lives on the Series root and rings for the live head', async () => {
    const session = householdSession()
    const task = await session.create({ recurrence: { rrule: 'FREQ=DAILY', timezone: TZ, isActive: true } })
    const ctx = session.ctx as any
    const rootId = task.doc.recurrence?.rootTaskId ?? task.taskId
    await task.complete()
    const head = session.liveHead(rootId)
    expect(head?._id).not.toBe(rootId)

    await createTaskReminder(ctx, session.user, { taskId: head!._id, ...atFiveEveryDay }, TUE_NOON)
    expect(session.ctx._data.reminders[0].owner).toEqual({ kind: 'task', taskId: rootId })
    expect(await listTaskReminders(ctx, session.user, rootId)).toHaveLength(1)

    expect(map(await claimDueReminders(ctx, TUE_17_00), 'headTaskId')).toEqual([head!._id])
  })

  it('a Task with a time-specific Due and no Reminder rings nothing', async () => {
    const session = householdSession()
    await session.create({ dueTime: TUE_17_00 })

    expect(await claimDueReminders(session.ctx as any, TUE_17_00)).toEqual([])
  })
})

describe('Task Reminder one-shot and Until done', () => {
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  const once = (at: number) => ({ at, untilDone: false, days: { kind: 'every_day' as const }, timezone: TZ })

  it('a one-shot rings once at its time, then lists as Rung and never rings again', async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any
    const reminderId = await createTaskReminderAt(
      ctx,
      session.user,
      { taskId: task.taskId, ...once(TUE_17_00) },
      TUE_NOON,
    )

    expect(map(await claimDueReminders(ctx, TUE_17_00), 'reminderId')).toEqual([reminderId])
    expect(await claimDueReminders(ctx, WED_17_00)).toEqual([])
    expect(session.ctx._data.reminders[0].nextFireAt).toBeUndefined()
    expect(await listTaskReminders(ctx, session.user, task.taskId)).toEqual([
      { _id: reminderId, hour: 17, minute: 0, days: { kind: 'every_day' }, at: TUE_17_00, untilDone: false },
    ])
  })

  it('a one-shot past its time while Complete stays quiet and does not ring after Uncomplete', async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any
    await createTaskReminderAt(ctx, session.user, { taskId: task.taskId, ...once(TUE_17_00) }, TUE_NOON)

    await task.complete()
    expect(await claimDueReminders(ctx, TUE_17_00)).toEqual([])
    await uncompleteForUserInner(ctx, session.user, { taskId: task.taskId })
    expect(await claimDueReminders(ctx, WED_17_00)).toEqual([])
  })

  it('moving a Rung one-shot into the future arms it again', async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any
    const reminderId = await createTaskReminderAt(
      ctx,
      session.user,
      { taskId: task.taskId, ...once(TUE_17_00) },
      TUE_NOON,
    )
    await claimDueReminders(ctx, TUE_17_00)

    await updateTaskReminderAt(ctx, session.user, { reminderId, ...once(THU_17_00) }, WED_17_00)
    expect(map(await claimDueReminders(ctx, THU_17_00), 'reminderId')).toEqual([reminderId])
  })

  it('Until done rings at its first time on any weekday, then on its days at the same clock', async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any
    // Tuesday first ring, then Thursdays only.
    await createTaskReminderAt(
      ctx,
      session.user,
      { taskId: task.taskId, at: TUE_17_00, untilDone: true, days: { kind: 'weekdays', days: [4] }, timezone: TZ },
      TUE_NOON,
    )

    expect(await claimDueReminders(ctx, TUE_17_00)).toHaveLength(1)
    expect(await claimDueReminders(ctx, WED_17_00)).toEqual([])
    expect(await claimDueReminders(ctx, THU_17_00)).toHaveLength(1)
  })

  it('the old clock-and-days edit from an installed mobile build turns a one-shot into Until done', async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any
    const reminderId = await createTaskReminderAt(
      ctx,
      session.user,
      { taskId: task.taskId, ...once(TUE_17_00) },
      TUE_NOON,
    )

    await updateReminder(ctx, session.user, { reminderId, ...atFiveEveryDay }, TUE_NOON)
    expect(await claimDueReminders(ctx, TUE_17_00)).toHaveLength(1)
    expect(await claimDueReminders(ctx, WED_17_00)).toHaveLength(1)
  })
})

describe('Task Reminder on a Series reads the Slot it rings in', () => {
  const MON_09_00 = Date.UTC(2026, 2, 2, 8, 0)
  const MON_13_00 = Date.UTC(2026, 2, 2, 12, 0)
  const MON_14_00 = Date.UTC(2026, 2, 2, 13, 0)
  const TUE_08_00 = Date.UTC(2026, 2, 3, 7, 0)
  const TUE_09_00 = Date.UTC(2026, 2, 3, 8, 0)
  const TUE_10_00 = Date.UTC(2026, 2, 3, 9, 0)
  const TUE_13_30 = Date.UTC(2026, 2, 3, 12, 30)
  const TUE_14_00 = Date.UTC(2026, 2, 3, 13, 0)
  const TUE_14_30 = Date.UTC(2026, 2, 3, 13, 30)
  const TUE_15_00 = Date.UTC(2026, 2, 3, 14, 0)
  const TUE_16_00 = Date.UTC(2026, 2, 3, 15, 0)
  const TUE_17_00 = Date.UTC(2026, 2, 3, 16, 0)
  const TUE_20_00 = Date.UTC(2026, 2, 3, 19, 0)
  const TUE_21_00 = Date.UTC(2026, 2, 3, 20, 0)
  const TUE_19_00 = Date.UTC(2026, 2, 3, 18, 0)
  const WED_09_00 = Date.UTC(2026, 2, 4, 8, 0)
  const WED_10_00 = Date.UTC(2026, 2, 4, 9, 0)
  const WED_14_00 = Date.UTC(2026, 2, 4, 13, 0)

  const clock = (hour: number, minute = 0) => ({ hour, minute, days: { kind: 'every_day' as const }, timezone: TZ })
  const series = (rrule: string): RecurrenceAttach => ({ rrule, timezone: TZ, isActive: true })

  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
    vi.useFakeTimers()
    vi.setSystemTime(MON_09_00)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const claimAt = async (ctx: any, nowMs: number) => {
    vi.setSystemTime(nowMs)
    return await claimDueReminders(ctx, nowMs)
  }

  const moveSlot = async (session: any, taskId: string, slot: number, dueTime: number) =>
    await updateForUserInner(session.ctx, session.user, { taskId, occurrenceDueTime: slot, dueTime } as any)

  const rowAt = (session: any, slot: number) =>
    find(session.ctx._data.tasks, (row: any) => (row.originalOccurrenceDueTime ?? row.dueTime) === slot)._id

  it('a daily Series done today stays quiet today and rings tomorrow', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: TUE_09_00, recurrence: series('FREQ=DAILY') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_09_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(14) }, TUE_09_00)

    await task.complete()

    expect(await claimAt(ctx, TUE_14_00)).toEqual([])
    expect(await claimAt(ctx, WED_14_00)).toHaveLength(1)
  })

  it('Uncomplete of today rings that Reminder again today', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: TUE_09_00, recurrence: series('FREQ=DAILY') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_09_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(14) }, TUE_09_00)
    await task.complete()

    await uncompleteForUserInner(ctx, session.user, { taskId: task.taskId })

    expect(await claimAt(ctx, TUE_14_00)).toHaveLength(1)
  })

  it('a Series that is not done today still rings', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: TUE_09_00, recurrence: series('FREQ=DAILY') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_09_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(14) }, TUE_09_00)

    expect(await claimAt(ctx, TUE_14_00)).toHaveLength(1)
  })

  it('Monday done on a Mon, Wed, Fri Series is quiet Monday and rings Wednesday', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: MON_09_00, recurrence: series('FREQ=WEEKLY;BYDAY=MO,WE,FR') })
    const ctx = session.ctx as any
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(14) }, MON_09_00)

    await task.complete()

    expect(await claimAt(ctx, MON_14_00)).toEqual([])
    expect(await claimAt(ctx, WED_14_00)).toHaveLength(1)
  })

  it('Monday completed late on Wednesday leaves the open Wednesday Slot ringing', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: MON_09_00, recurrence: series('FREQ=WEEKLY;BYDAY=MO,WE,FR') })
    const ctx = session.ctx as any
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(14) }, WED_09_00)
    vi.setSystemTime(WED_10_00)

    await task.complete()

    expect(await claimAt(ctx, WED_14_00)).toHaveLength(1)
  })

  it('a missed Monday does not keep Tuesday ringing once Tuesday is done', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: MON_09_00, recurrence: series('FREQ=DAILY') })
    const ctx = session.ctx as any
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(14) }, TUE_09_00)
    vi.setSystemTime(TUE_10_00)

    await markAsCompletedForUserInner(ctx, session.user, { taskId: task.taskId, occurrenceDueTime: TUE_09_00 })

    expect(session.liveHead(task.taskId)?.dueTime).toBe(MON_09_00)
    expect(await claimAt(ctx, TUE_14_00)).toEqual([])
  })

  it('a weekly Series keeps its day-before ring after last week is done', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: MON_09_00, recurrence: series('FREQ=WEEKLY') })
    const ctx = session.ctx as any
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(14) }, MON_09_00)

    await task.complete()

    expect(await claimAt(ctx, MON_14_00)).toEqual([])
    expect(await claimAt(ctx, TUE_14_00)).toHaveLength(1)
  })

  it('an hourly Series done at 13:00 is quiet at 13:30 and rings at 14:30', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: MON_13_00, recurrence: series('FREQ=HOURLY') })
    const ctx = session.ctx as any
    vi.setSystemTime(MON_13_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(13, 30) }, MON_13_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(14, 30) }, MON_13_00)

    await task.complete()

    expect(await claimAt(ctx, MON_13_00 + 30 * 60_000)).toEqual([])
    expect(await claimAt(ctx, MON_14_00 + 30 * 60_000)).toHaveLength(1)
  })

  it('two Slots a day: 09:00 done is quiet at 10:00 and the open 14:00 Slot rings at 15:00', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: TUE_09_00, recurrence: series('FREQ=DAILY;BYHOUR=9,14') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_09_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(10) }, TUE_09_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(15) }, TUE_09_00)

    await task.complete()

    expect(await claimAt(ctx, TUE_10_00)).toEqual([])
    expect(await claimAt(ctx, TUE_15_00)).toHaveLength(1)
  })

  it('two Slots a day: 14:00 ticked early leaves the open 09:00 Slot ringing at 10:00', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: TUE_09_00, recurrence: series('FREQ=DAILY;BYHOUR=9,14') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_08_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(10) }, TUE_08_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(15) }, TUE_08_00)

    await markAsCompletedForUserInner(ctx, session.user, { taskId: task.taskId, occurrenceDueTime: TUE_14_00 })

    expect(await claimAt(ctx, TUE_10_00)).toHaveLength(1)
    expect(await claimAt(ctx, TUE_15_00)).toEqual([])
  })

  it('a ring ahead of the first Slot of the day stays quiet once that Slot is done', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: TUE_09_00, recurrence: series('FREQ=DAILY') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_08_00 - 60 * 60_000)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(8) }, TUE_08_00 - 60 * 60_000)

    await task.complete()

    expect(await claimAt(ctx, TUE_08_00)).toEqual([])
  })

  it('a Slot moved later today and still open rings after the earlier Slot is done', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: TUE_09_00, recurrence: series('FREQ=DAILY;BYHOUR=9,14') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_09_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(15) }, TUE_09_00)

    await task.complete()
    await moveSlot(session, task.taskId, TUE_14_00, TUE_14_30)

    expect(await claimAt(ctx, TUE_15_00)).toHaveLength(1)
  })

  it("tomorrow's Slot moved to this evening rings after today's Slot is done", async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: TUE_09_00, recurrence: series('FREQ=DAILY') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_09_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(21) }, TUE_09_00)

    await task.complete()
    await moveSlot(session, task.taskId, WED_09_00, TUE_20_00)

    expect(await claimAt(ctx, TUE_21_00)).toHaveLength(1)
  })

  it("a missed Slot moved to this afternoon rings after today's Slot is done", async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: MON_09_00, recurrence: series('FREQ=DAILY') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_09_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(17) }, TUE_09_00)

    await moveSlot(session, task.taskId, MON_09_00, TUE_16_00)
    await markAsCompletedForUserInner(ctx, session.user, { taskId: task.taskId, occurrenceDueTime: TUE_09_00 })

    expect(await claimAt(ctx, TUE_17_00)).toHaveLength(1)
  })

  it('a done Slot counts where it was moved to: 14:00 moved to 08:00 leaves 09:00 ringing at 15:00', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: TUE_09_00, recurrence: series('FREQ=DAILY;BYHOUR=9,14') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_08_00 - 60 * 60_000)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(15) }, TUE_08_00 - 60 * 60_000)

    await moveSlot(session, task.taskId, TUE_14_00, TUE_08_00)
    await markAsCompletedForUserInner(ctx, session.user, { taskId: rowAt(session, TUE_14_00) })

    expect(await claimAt(ctx, TUE_15_00)).toHaveLength(1)
  })

  it('a done Slot counts where it was moved to: 09:00 moved to 16:00 leaves 14:00 open and 10:00 ringing', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: MON_09_00, recurrence: series('FREQ=DAILY;BYHOUR=9,14') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_08_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(10) }, TUE_08_00)

    await moveSlot(session, task.taskId, TUE_09_00, TUE_16_00)
    await markAsCompletedForUserInner(ctx, session.user, { taskId: rowAt(session, TUE_09_00) })

    expect(await claimAt(ctx, TUE_10_00)).toHaveLength(1)
  })

  it('an uncompleted root Slot rings even when the head has moved past the day', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: TUE_09_00, recurrence: series('FREQ=DAILY;BYHOUR=9,14') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_09_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(10) }, TUE_09_00)

    await task.complete()
    await markAsCompletedForUserInner(ctx, session.user, { taskId: task.taskId, occurrenceDueTime: TUE_14_00 })
    await uncompleteForUserInner(ctx, session.user, { taskId: rowAt(session, TUE_09_00) })

    expect(await claimAt(ctx, TUE_10_00)).toHaveLength(1)
  })

  it('an every-2-hours Series done at 13:00 is quiet at 14:30 and rings at 15:30', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: MON_13_00, recurrence: series('FREQ=HOURLY;INTERVAL=2') })
    const ctx = session.ctx as any
    vi.setSystemTime(MON_13_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(14, 30) }, MON_13_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(15, 30) }, MON_13_00)

    await task.complete()

    expect(await claimAt(ctx, MON_14_00 + 30 * 60_000)).toEqual([])
    expect(await claimAt(ctx, MON_14_00 + 90 * 60_000)).toHaveLength(1)
  })

  it('a missed Slot moved onto the exact time of a done Slot still rings', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: MON_09_00, recurrence: series('FREQ=DAILY') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_09_00)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(17) }, TUE_09_00)

    await moveSlot(session, task.taskId, MON_09_00, TUE_09_00)
    await markAsCompletedForUserInner(ctx, session.user, { taskId: task.taskId, occurrenceDueTime: TUE_09_00 })

    expect(await claimAt(ctx, TUE_17_00)).toHaveLength(1)
  })

  it('a done Slot moved onto an untouched Slot leaves that Slot ringing', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: MON_09_00, recurrence: series('FREQ=DAILY;BYHOUR=9,14') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_08_00 - 60 * 60_000)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(8) }, TUE_08_00 - 60 * 60_000)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(10) }, TUE_08_00 - 60 * 60_000)

    await moveSlot(session, task.taskId, TUE_14_00, TUE_09_00)
    await markAsCompletedForUserInner(ctx, session.user, { taskId: rowAt(session, TUE_14_00) })

    expect(await claimAt(ctx, TUE_08_00)).toHaveLength(1)
    expect(await claimAt(ctx, TUE_10_00)).toHaveLength(1)
  })

  it('a ring ahead of every done Slot on an hourly Series still rings', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: TUE_09_00, recurrence: series('FREQ=HOURLY') })
    const ctx = session.ctx as any
    delete find(ctx._data.tasks, { _id: task.taskId }).tracking
    vi.setSystemTime(TUE_08_00 - 60 * 60_000)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(8) }, TUE_08_00 - 60 * 60_000)

    await task.complete()

    expect(await claimAt(ctx, TUE_08_00)).toHaveLength(1)
  })

  it('an hourly Slot moved earlier and done keeps ringing', async () => {
    const session = householdSession()
    const task = await session.create({ dueTime: MON_09_00, recurrence: series('FREQ=HOURLY') })
    const ctx = session.ctx as any
    vi.setSystemTime(TUE_13_30)
    await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...clock(13, 45) }, TUE_13_30)
    await moveSlot(session, task.taskId, TUE_14_00, TUE_13_30)
    await markAsCompletedForUserInner(ctx, session.user, { taskId: rowAt(session, TUE_14_00) })

    expect(await claimAt(ctx, TUE_13_30 + 15 * 60_000)).toHaveLength(1)
  })

  it('three daily pills counting on one Habit: taking one silences only its own ring', async () => {
    const ORG = 'org_1' as any
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      orgs: [{ _id: ORG }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [], orgId: ORG }],
      teamMemberLinks: [],
      tasks: [],
      habits: [],
      habitChecks: [],
      habitLinks: [],
      reminders: [],
    }) as any
    const owner = ctx._data.users[0]
    vi.setSystemTime(TUE_09_00)
    const habitId = await createHabit(ctx, owner, {
      orgId: ORG,
      title: 'Take a pill',
      rrule: 'FREQ=DAILY',
      target: 3,
      timezone: TZ,
    })
    const pill = async (title: string, hour: number) => {
      const task = await createForUserInner(ctx, owner, {
        title,
        teamId: 'team_a',
        dueTime: Date.UTC(2026, 2, 3, hour - 1, 0),
        recurrence: series('FREQ=DAILY'),
      })
      const taskId = task!._id as string
      const linkId = await linkTaskToHabit(ctx, owner, { taskId, habitId })
      await setHabitLinkCounting(ctx, owner, { linkId, counting: true })
      await createTaskReminder(ctx, owner, { taskId, ...clock(hour) }, TUE_09_00)
      return taskId
    }
    const morning = await pill('Morning pill', 10)
    const noon = await pill('Noon pill', 14)
    await pill('Evening pill', 19)

    expect(map(await claimAt(ctx, TUE_10_00), 'title')).toEqual(['Morning pill'])
    await markAsCompletedForUserInner(ctx, owner, { taskId: morning })
    vi.setSystemTime(TUE_13_30)
    await markAsCompletedForUserInner(ctx, owner, { taskId: noon })

    expect(find(await listHabitLedger(ctx, owner, ORG, TUE_13_30), { _id: habitId })?.count).toBe(2)
    expect(await claimAt(ctx, TUE_14_00)).toEqual([])
    expect(map(await claimAt(ctx, TUE_19_00), 'title')).toEqual(['Evening pill'])
    expect(map(await claimAt(ctx, WED_10_00), 'title')).toEqual(['Morning pill'])
  })
})

describe('Reminder quotas', () => {
  const once = (at: number) => ({ at, untilDone: false, days: { kind: 'every_day' as const }, timezone: TZ })
  beforeEach(() => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  it(`refuses a Reminder past ${MAX_REMINDERS_PER_OWNER} on one Task`, async () => {
    const session = householdSession()
    const task = await session.create()
    const ctx = session.ctx as any
    for (let i = 0; i < MAX_REMINDERS_PER_OWNER; i += 1) {
      await createTaskReminderAt(ctx, session.user, { taskId: task.taskId, ...once(TUE_17_00) }, TUE_NOON)
    }
    await expect(
      createTaskReminderAt(ctx, session.user, { taskId: task.taskId, ...once(TUE_17_00) }, TUE_NOON),
    ).rejects.toThrow(`At most ${MAX_REMINDERS_PER_OWNER}`)
    await expect(
      createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON),
    ).rejects.toThrow(`At most ${MAX_REMINDERS_PER_OWNER}`)
  })

  it(`refuses a new armed Reminder once a user has ${MAX_ARMED_REMINDERS_PER_USER}, across Tasks`, async () => {
    const session = householdSession()
    const ctx = session.ctx as any
    const perTask = MAX_REMINDERS_PER_OWNER
    for (let t = 0; t < MAX_ARMED_REMINDERS_PER_USER / perTask; t += 1) {
      const task = await session.create({ title: `Task ${t}` })
      for (let i = 0; i < perTask; i += 1) {
        await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON)
      }
    }
    const extra = await session.create({ title: 'One more' })
    await expect(
      createTaskReminder(ctx, session.user, { taskId: extra.taskId, ...atFiveEveryDay }, TUE_NOON),
    ).rejects.toThrow(`At most ${MAX_ARMED_REMINDERS_PER_USER}`)
  })

  it('refuses to re-arm a spent Reminder once the user is at the armed cap', async () => {
    const session = householdSession()
    const ctx = session.ctx as any
    const spentTask = await session.create({ title: 'Spent' })
    const spent = await createTaskReminderAt(
      ctx,
      session.user,
      { taskId: spentTask.taskId, ...once(TUE_NOON - 3 * 3_600_000) },
      TUE_NOON,
    )
    expect(find(session.ctx._data.reminders, { _id: spent })?.nextFireAt).toBeUndefined()
    for (let t = 0; t < MAX_ARMED_REMINDERS_PER_USER / MAX_REMINDERS_PER_OWNER; t += 1) {
      const task = await session.create({ title: `Task ${t}` })
      for (let i = 0; i < MAX_REMINDERS_PER_OWNER; i += 1) {
        await createTaskReminder(ctx, session.user, { taskId: task.taskId, ...atFiveEveryDay }, TUE_NOON)
      }
    }
    await expect(updateReminder(ctx, session.user, { reminderId: spent, ...atFiveEveryDay }, TUE_NOON)).rejects.toThrow(
      `At most ${MAX_ARMED_REMINDERS_PER_USER}`,
    )
    await expect(
      updateTaskReminderAt(ctx, session.user, { reminderId: spent, ...once(TUE_NOON + 3_600_000) }, TUE_NOON),
    ).rejects.toThrow(`At most ${MAX_ARMED_REMINDERS_PER_USER}`)
  })
})
