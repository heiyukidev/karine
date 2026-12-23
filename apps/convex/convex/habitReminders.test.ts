import { afterEach, describe, expect, it, vi } from 'vitest'
import { find, map } from 'lodash'
import * as productAnalytics from './lib/productAnalytics'
import { createInteraction, createMultiTableMockCtx } from './tasks.interactions.fixture.test'
import { createHabit, markHabitDone, transitionHabit, undoHabitCheck } from './lib/habitLedger'
import {
  claimDueReminders,
  createHabitReminder,
  createTaskReminder,
  listHabitReminders,
  removeReminder,
  updateReminder,
} from './lib/reminders'
import { sendDueReminders } from './notifications'

const { sendPushNotification } = vi.hoisted(() => ({ sendPushNotification: vi.fn(async () => undefined) }))

vi.mock('@convex-dev/expo-push-notifications', () => ({
  PushNotifications: class {
    sendPushNotification = sendPushNotification
  },
}))

const TZ = 'Africa/Tunis'
const ORG = 'org_1' as any

const localTime = (month: number, day: number, hour: number, minute = 0) =>
  Date.UTC(2026, month - 1, day, hour - 1, minute)

const SUN_MAR_01_NOON = localTime(3, 1, 12)
const MON_08_00 = localTime(3, 2, 8)
const MON_10_00 = localTime(3, 2, 10)
const TUE_08_00 = localTime(3, 3, 8)
const TUE_18_00 = localTime(3, 3, 18)
const WED_08_00 = localTime(3, 4, 8)
const WED_20_00 = localTime(3, 4, 20)
const THU_08_00 = localTime(3, 5, 8)
const FRI_08_00 = localTime(3, 6, 8)
const NEXT_MON_08_00 = localTime(3, 9, 8)

const gym = { title: 'Gym', rrule: 'FREQ=WEEKLY', target: 2, timezone: TZ }
const atEightEveryDay = { hour: 8, minute: 0, days: { kind: 'every_day' as const }, timezone: TZ }

const household = async () => {
  const ctx = createMultiTableMockCtx({
    users: [
      { _id: 'user_1', clerkId: 'clerk_user_1' },
      { _id: 'user_2', clerkId: 'clerk_user_2' },
    ],
    teams: [{ _id: 'team_a', memberIds: ['user_1', 'user_2'], ownerIds: [], orgId: ORG }],
    teamMemberLinks: [],
    habits: [],
    habitChecks: [],
    reminders: [],
  }) as any
  const owner = ctx._data.users[0]
  const housemate = ctx._data.users[1]
  const habitId = await createHabit(ctx, owner, { orgId: ORG, ...gym })
  const addReminder = (schedule = atEightEveryDay) =>
    createHabitReminder(ctx, owner, { habitId, ...schedule }, SUN_MAR_01_NOON)
  const claimAt = (nowMs: number) => claimDueReminders(ctx, nowMs)
  return { ctx, owner, housemate, habitId, addReminder, claimAt }
}

describe('Gym twice a week, ping me at 8:00 until I have done it twice', () => {
  it('fires Monday and Tuesday, is quiet Wednesday after two checks, and fires Thursday after one is undone', async () => {
    const { ctx, owner, habitId, addReminder, claimAt } = await household()
    const reminderId = await addReminder()

    expect(await claimAt(MON_08_00)).toEqual([
      { kind: 'habit', reminderId, habitId, title: 'Gym', body: '0/2 this week', ownerId: owner._id },
    ])
    await markHabitDone(ctx, owner, habitId, MON_10_00)

    expect(map(await claimAt(TUE_08_00), 'body')).toEqual(['1/2 this week'])
    await markHabitDone(ctx, owner, habitId, TUE_18_00)

    expect(await claimAt(WED_08_00)).toEqual([])
    await undoHabitCheck(ctx, owner, { habitId }, WED_20_00)

    expect(map(await claimAt(THU_08_00), 'body')).toEqual(['1/2 this week'])
    expect(ctx._data.habitChecks).toHaveLength(2)
  })

  it('starts the count over next week after the target was met', async () => {
    const { ctx, owner, habitId, addReminder, claimAt } = await household()
    await addReminder()
    await markHabitDone(ctx, owner, habitId, MON_10_00)
    await markHabitDone(ctx, owner, habitId, TUE_18_00)

    for (const day of [4, 5, 6, 7, 8]) expect(await claimAt(localTime(3, day, 8))).toEqual([])
    expect(map(await claimAt(NEXT_MON_08_00), 'body')).toEqual(['0/2 this week'])
  })

  it('two Reminders at the same clock fire twice', async () => {
    const { addReminder, claimAt } = await household()
    await addReminder()
    await addReminder()

    expect(await claimAt(MON_08_00)).toHaveLength(2)
  })

  it('is quiet while the Habit is Ended or archived, and Resume and Restore keep the same Reminder', async () => {
    const { ctx, owner, habitId, addReminder, claimAt } = await household()
    const reminderId = await addReminder()

    await transitionHabit(ctx, owner, habitId, 'end')
    expect(await claimAt(MON_08_00)).toEqual([])
    await transitionHabit(ctx, owner, habitId, 'resume')
    expect(map(await claimAt(TUE_08_00), 'reminderId')).toEqual([reminderId])

    await transitionHabit(ctx, owner, habitId, 'archive')
    expect(await claimAt(WED_08_00)).toEqual([])
    await transitionHabit(ctx, owner, habitId, 'restore')
    expect(map(await claimAt(THU_08_00), 'reminderId')).toEqual([reminderId])
  })

  it('fires only on the chosen weekdays', async () => {
    const { addReminder, claimAt } = await household()
    await addReminder({ ...atEightEveryDay, days: { kind: 'weekdays', days: [1, 4] } as any })

    expect(await claimAt(MON_08_00)).toHaveLength(1)
    expect(await claimAt(TUE_08_00)).toEqual([])
    expect(await claimAt(WED_08_00)).toEqual([])
    expect(await claimAt(THU_08_00)).toHaveLength(1)
  })
})

describe('Habit Reminder belongs to the Habit Owner', () => {
  afterEach(() => {
    vi.useRealTimers()
    sendPushNotification.mockClear()
  })

  it('a List member never receives the push, with no buttons and no List fan-out', async () => {
    const { ctx, owner, habitId, addReminder } = await household()
    await addReminder()
    vi.useFakeTimers({ now: MON_08_00, toFake: ['Date'] })
    const actionCtx = {
      runMutation: async (_ref: unknown, args: { nowMs: number }) => claimDueReminders(ctx, args.nowMs),
      runQuery: async () => {
        throw new Error('Habit Reminder must not look up List recipients')
      },
      runAction: async () => {
        throw new Error('Habit Reminder must not send email')
      },
    }

    await (sendDueReminders as any)._handler(actionCtx, {})

    expect(sendPushNotification).toHaveBeenCalledOnce()
    expect(sendPushNotification).toHaveBeenCalledWith(actionCtx, {
      userId: owner._id,
      notification: expect.objectContaining({ title: 'Gym', body: '0/2 this week', data: { habitId } }),
    })
    expect(sendPushNotification.mock.calls[0]).not.toHaveProperty([1, 'notification', 'categoryId'])
  })

  it('a failed Habit push is logged as a habit reminder failure', async () => {
    const { ctx, addReminder } = await household()
    await addReminder()
    vi.useFakeTimers({ now: MON_08_00, toFake: ['Date'] })
    sendPushNotification.mockRejectedValueOnce(new Error('push service down'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const actionCtx = {
      runMutation: async (_ref: unknown, args: { nowMs: number }) => claimDueReminders(ctx, args.nowMs),
    }

    await (sendDueReminders as any)._handler(actionCtx, {})

    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('Failed to send habit reminder notification'))
    expect(consoleError).not.toHaveBeenCalledWith(expect.stringContaining('task reminder'))
    consoleError.mockRestore()
  })

  it('a List member cannot see, add, edit, or remove the Owner Reminders', async () => {
    const { ctx, owner, housemate, habitId, addReminder } = await household()
    const reminderId = await addReminder()

    await expect(listHabitReminders(ctx, housemate, habitId)).rejects.toThrow()
    await expect(
      createHabitReminder(ctx, housemate, { habitId, ...atEightEveryDay }, SUN_MAR_01_NOON),
    ).rejects.toThrow()
    await expect(
      updateReminder(ctx, housemate, { reminderId, ...atEightEveryDay, hour: 6 }, SUN_MAR_01_NOON),
    ).rejects.toThrow()
    await expect(removeReminder(ctx, housemate, reminderId)).rejects.toThrow()
    expect(await listHabitReminders(ctx, owner, habitId)).toEqual([
      { _id: reminderId, hour: 8, minute: 0, days: { kind: 'every_day' } },
    ])
  })

  it('Owner lists by clock, edits, and removes Habit Reminders', async () => {
    const { ctx, owner, habitId, addReminder, claimAt } = await household()
    const evening = await addReminder({ ...atEightEveryDay, hour: 19 })
    const morning = await addReminder()
    expect(map(await listHabitReminders(ctx, owner, habitId), '_id')).toEqual([morning, evening])

    await updateReminder(
      ctx,
      owner,
      { reminderId: evening, ...atEightEveryDay, hour: 7, days: { kind: 'weekdays', days: [5] } },
      SUN_MAR_01_NOON,
    )
    expect(await listHabitReminders(ctx, owner, habitId)).toEqual([
      { _id: evening, hour: 7, minute: 0, days: { kind: 'weekdays', days: [5] } },
      { _id: morning, hour: 8, minute: 0, days: { kind: 'every_day' } },
    ])

    await removeReminder(ctx, owner, morning)
    expect(await claimAt(THU_08_00)).toEqual([])
    expect(map(await claimAt(FRI_08_00), 'reminderId')).toEqual([evening])
  })
})

describe('Habit Reminder counts the period where the Habit lives, and rings on the Reminder clock', () => {
  const PARIS = 'Europe/Paris'
  const NEW_YORK = 'America/New_York'
  const utc = (day: number, hour: number) => Date.UTC(2026, 0, day, hour)

  const parisHabitWithNewYorkReminder = async (habit: { rrule: string; target: number }, createdAtMs: number) => {
    const ctx = createMultiTableMockCtx({
      users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
      teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [], orgId: ORG }],
      teamMemberLinks: [],
      habits: [],
      habitChecks: [],
      reminders: [],
    }) as any
    const owner = ctx._data.users[0]
    const habitId = await createHabit(ctx, owner, { orgId: ORG, title: 'Gym', timezone: PARIS, ...habit })
    await createHabitReminder(
      ctx,
      owner,
      {
        habitId,
        hour: habit.rrule === 'FREQ=DAILY' ? 8 : 20,
        minute: 0,
        days: { kind: 'every_day' },
        timezone: NEW_YORK,
      },
      createdAtMs,
    )
    return { ctx, owner, habitId }
  }

  it('a daily Habit checked Tue 01:00 Paris (Mon 19:00 New York) stays quiet at Tue 08:00 New York', async () => {
    const TUE_01_00_PARIS = utc(6, 0)
    const TUE_08_00_NEW_YORK = utc(6, 13)
    const { ctx, owner, habitId } = await parisHabitWithNewYorkReminder({ rrule: 'FREQ=DAILY', target: 1 }, utc(5, 20))
    await markHabitDone(ctx, owner, habitId, TUE_01_00_PARIS)

    expect(await claimDueReminders(ctx, TUE_08_00_NEW_YORK)).toEqual([])
  })

  it('a weekly Habit done twice last week rings "0/2 this week" at Sun 20:00 New York (Mon 02:00 Paris)', async () => {
    const SUN_20_00_NEW_YORK = utc(12, 1)
    const { ctx, owner, habitId } = await parisHabitWithNewYorkReminder(
      { rrule: 'FREQ=WEEKLY', target: 2 },
      utc(11, 12),
    )
    await markHabitDone(ctx, owner, habitId, utc(6, 11))
    await markHabitDone(ctx, owner, habitId, utc(7, 11))

    expect(map(await claimDueReminders(ctx, SUN_20_00_NEW_YORK), 'body')).toEqual(['0/2 this week'])
  })
})

describe('Habit Reminder claim isolation and membership', () => {
  it('a Habit that fails to evaluate is skipped and the Task Reminder in the same claim still rings', async () => {
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
    const session = createInteraction()
    const ctx = session.ctx as any
    const habitId = await createHabit(ctx, session.user, { orgId: ORG, ...gym })
    const habitReminderId = await createHabitReminder(
      ctx,
      session.user,
      { habitId, ...atEightEveryDay },
      SUN_MAR_01_NOON,
    )
    const task = await session.create({ title: 'Take the bins out' })
    const taskReminderId = await createTaskReminder(
      ctx,
      session.user,
      { taskId: task.taskId, ...atEightEveryDay },
      SUN_MAR_01_NOON,
    )
    await ctx.db.patch(habitId, { rrule: 'FREQ=HOURLY' })

    expect(map(await claimDueReminders(ctx, MON_08_00), 'reminderId')).toEqual([taskReminderId])
    expect(find(ctx._data.reminders, { _id: habitReminderId })?.nextFireAt).toBe(TUE_08_00)
  })

  it('stays quiet while the Owner is no longer a member of the Habit org, and rings again once they are back', async () => {
    const { ctx, owner, addReminder, claimAt } = await household()
    const reminderId = await addReminder()

    ctx._data.teams[0] = { ...ctx._data.teams[0], memberIds: ['user_2'] }
    expect(await claimAt(MON_08_00)).toEqual([])
    expect(find(ctx._data.reminders, { _id: reminderId })?.nextFireAt).toBe(TUE_08_00)

    ctx._data.teams[0] = { ...ctx._data.teams[0], memberIds: [owner._id, 'user_2'] }
    expect(map(await claimAt(TUE_08_00), 'reminderId')).toEqual([reminderId])
  })
})
