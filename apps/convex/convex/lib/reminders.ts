import { ConvexError } from 'convex/values'
import { createConsoleLogger } from '@karine/logger'
import { map, pick, sortBy } from 'lodash'
import { occurrenceWriteArgs } from '@karine/types/series'
import { periodCount } from '@karine/task-logic/habit'
import { habitLedgerLine } from '@karine/task-logic/habits-chrome'
import {
  nextReminderFireAt,
  nextTaskReminderFireAt,
  parseReminderSchedule,
  parseTaskReminderSchedule,
  reminderFires,
  taskReminderFires,
  type ReminderDays,
  type ReminderFireOwner,
  type ReminderScheduleInput,
  type TaskReminderScheduleInput,
} from '@karine/task-logic/reminder'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { habitSnapshotAt, isOrgMember, loadOwnedHabit } from './habitLedger'
import { loadSeries } from './seriesHead'
import { isDoneForDay } from './slotTimeline'
import { assertOwnerCanWriteTask, isTaskOwner } from './taskShareAuthz'

export type ReminderRow = {
  _id: Id<'reminders'>
  hour: number
  minute: number
  days: ReminderDays
}

/** `at` is the next ring for Until done, and the one ring for a one-shot, so a past one-shot reads as Rung. */
export type TaskReminderRow = ReminderRow & { at: number; untilDone: boolean }

type ReminderOwner = Doc<'reminders'>['owner']

const isUntilDone = (reminder: Pick<Doc<'reminders'>, 'untilDone'>): boolean => reminder.untilDone ?? true

// A Reminder set for the current minute still rings.
const WRITE_GRACE_MS = 60_000

const findTaskSeries = (ctx: QueryCtx | MutationCtx, taskId: string) =>
  loadSeries(ctx, occurrenceWriteArgs(taskId).baseTaskId)

const loadTaskSeries = async (ctx: QueryCtx | MutationCtx, taskId: string) => {
  const series = await findTaskSeries(ctx, taskId)
  if (!series) throw new Error('Task not found')
  return series
}

const assertCanConfigure = async (ctx: MutationCtx, user: Doc<'users'>, owner: ReminderOwner): Promise<void> => {
  switch (owner.kind) {
    case 'task': {
      const series = await loadTaskSeries(ctx, owner.taskId)
      await assertOwnerCanWriteTask(ctx, user, series.headTask)
      return
    }
    case 'habit':
      await loadOwnedHabit(ctx, user, owner.habitId)
      return
  }
}

const loadOwnedReminder = async (ctx: MutationCtx, user: Doc<'users'>, reminderId: Id<'reminders'>) => {
  const reminder = await ctx.db.get(reminderId)
  if (!reminder) throw new Error('Reminder not found')
  await assertCanConfigure(ctx, user, reminder.owner)
  return reminder
}

const scheduleFields = (input: ReminderScheduleInput, nowMs: number) => {
  const schedule = parseReminderSchedule(input)
  return { ...schedule, nextFireAt: nextReminderFireAt(schedule, nowMs, schedule.timezone) }
}

const toRows = (reminders: Doc<'reminders'>[]): ReminderRow[] =>
  map(sortBy(reminders, ['hour', 'minute', '_creationTime']), (reminder) =>
    pick(reminder, ['_id', 'hour', 'minute', 'days']),
  )

export const MAX_REMINDERS_PER_OWNER = 20
export const MAX_ARMED_REMINDERS_PER_USER = 200

// Each ring can notify every List member, and the cron claims a fixed batch per minute for all users, so one user's
// pile of Reminders would spam their List and delay everyone else's.
const assertReminderQuota = async (ctx: MutationCtx, userId: Id<'users'>, owner: ReminderOwner): Promise<void> => {
  const forOwner =
    owner.kind === 'task'
      ? await ctx.db
          .query('reminders')
          .withIndex('by_owner_taskId', (q) => q.eq('owner.taskId', owner.taskId))
          .take(MAX_REMINDERS_PER_OWNER)
      : await ctx.db
          .query('reminders')
          .withIndex('by_owner_habitId', (q) => q.eq('owner.habitId', owner.habitId))
          .take(MAX_REMINDERS_PER_OWNER)
  if (forOwner.length >= MAX_REMINDERS_PER_OWNER) {
    throw new ConvexError(`At most ${MAX_REMINDERS_PER_OWNER} Reminders per item`)
  }
  await assertArmedQuota(ctx, userId)
}

const assertArmedQuota = async (ctx: MutationCtx, userId: Id<'users'>): Promise<void> => {
  const armed = await ctx.db
    .query('reminders')
    .withIndex('by_userId_nextFireAt', (q) => q.eq('userId', userId).gte('nextFireAt', 0))
    .take(MAX_ARMED_REMINDERS_PER_USER)
  if (armed.length >= MAX_ARMED_REMINDERS_PER_USER) {
    throw new ConvexError(`At most ${MAX_ARMED_REMINDERS_PER_USER} active Reminders`)
  }
}

const insertReminder = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  owner: ReminderOwner,
  schedule: ReminderScheduleInput,
  nowMs: number,
): Promise<Id<'reminders'>> => {
  await assertReminderQuota(ctx, user._id, owner)
  return await ctx.db.insert('reminders', { owner, userId: user._id, ...scheduleFields(schedule, nowMs) })
}

const toTaskRow = (reminder: Doc<'reminders'>): TaskReminderRow => {
  const untilDone = isUntilDone(reminder)
  const at = untilDone
    ? (reminder.nextFireAt ?? reminder.firstAt ?? reminder._creationTime)
    : (reminder.firstAt ?? reminder.nextFireAt ?? reminder._creationTime)
  return { ...pick(reminder, ['_id', 'hour', 'minute', 'days']), at, untilDone }
}

export const listTaskReminders = async (
  ctx: QueryCtx,
  user: Doc<'users'>,
  taskId: string,
): Promise<TaskReminderRow[]> => {
  // A Task hard-deleted while its Reminders are on screen re-runs this query; show none instead of throwing.
  const series = await findTaskSeries(ctx, taskId)
  if (!series || !isTaskOwner(user._id, series.headTask)) return []
  const reminders = await ctx.db
    .query('reminders')
    .withIndex('by_owner_taskId', (q) => q.eq('owner.taskId', series.rootTaskId as Id<'tasks'>))
    .collect()
  return sortBy(map(reminders, toTaskRow), ['at', '_creationTime'])
}

const taskScheduleFields = (input: TaskReminderScheduleInput, nowMs: number) => {
  const schedule = parseTaskReminderSchedule(input)
  return { ...schedule, nextFireAt: nextTaskReminderFireAt(schedule, nowMs - WRITE_GRACE_MS, schedule.timezone) }
}

/** Creates a Task Reminder that rings once at `at`, and with `untilDone` keeps ringing until the Task is done. */
export const createTaskReminderAt = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: TaskReminderScheduleInput & { taskId: string },
  nowMs: number,
): Promise<Id<'reminders'>> => {
  const series = await loadTaskSeries(ctx, args.taskId)
  await assertOwnerCanWriteTask(ctx, user, series.headTask)
  const { taskId: _taskId, ...schedule } = args
  const owner: ReminderOwner = { kind: 'task', taskId: series.rootTaskId as Id<'tasks'> }
  await assertReminderQuota(ctx, user._id, owner)
  return await ctx.db.insert('reminders', { owner, userId: user._id, ...taskScheduleFields(schedule, nowMs) })
}

/** Moving a Rung one-shot into the future arms it again. */
export const updateTaskReminderAt = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: TaskReminderScheduleInput & { reminderId: Id<'reminders'> },
  nowMs: number,
): Promise<void> => {
  const reminder = await loadOwnedReminder(ctx, user, args.reminderId)
  if (reminder.owner.kind !== 'task') throw new Error('Not a Task Reminder')
  const { reminderId: _reminderId, ...schedule } = args
  if (reminder.nextFireAt === undefined) await assertArmedQuota(ctx, user._id)
  await ctx.db.patch(reminder._id, taskScheduleFields(schedule, nowMs))
}

export const createTaskReminder = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: ReminderScheduleInput & { taskId: string },
  nowMs: number,
): Promise<Id<'reminders'>> => {
  const series = await loadTaskSeries(ctx, args.taskId)
  await assertOwnerCanWriteTask(ctx, user, series.headTask)
  // Installed mobile builds still call this with a clock and days, so it makes an Until done Reminder.
  return await insertReminder(ctx, user, { kind: 'task', taskId: series.rootTaskId as Id<'tasks'> }, args, nowMs)
}

export const listHabitReminders = async (
  ctx: QueryCtx,
  user: Doc<'users'>,
  habitId: Id<'habits'>,
): Promise<ReminderRow[]> => {
  const habit = await loadOwnedHabit(ctx, user, habitId)
  return toRows(
    await ctx.db
      .query('reminders')
      .withIndex('by_owner_habitId', (q) => q.eq('owner.habitId', habit._id))
      .collect(),
  )
}

export const createHabitReminder = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: ReminderScheduleInput & { habitId: Id<'habits'> },
  nowMs: number,
): Promise<Id<'reminders'>> => {
  const habit = await loadOwnedHabit(ctx, user, args.habitId)
  return await insertReminder(ctx, user, { kind: 'habit', habitId: habit._id }, args, nowMs)
}

export const updateReminder = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: ReminderScheduleInput & { reminderId: Id<'reminders'> },
  nowMs: number,
): Promise<void> => {
  const reminder = await loadOwnedReminder(ctx, user, args.reminderId)
  const untilDoneAgain = reminder.owner.kind === 'task' ? { untilDone: true, firstAt: undefined } : {}
  if (reminder.nextFireAt === undefined) await assertArmedQuota(ctx, user._id)
  await ctx.db.patch(reminder._id, { ...scheduleFields(args, nowMs), ...untilDoneAgain })
}

export const removeReminder = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  reminderId: Id<'reminders'>,
): Promise<void> => {
  const reminder = await loadOwnedReminder(ctx, user, reminderId)
  await ctx.db.delete(reminder._id)
}

export type TaskReminderSend = {
  kind: 'task'
  reminderId: Id<'reminders'>
  headTaskId: Id<'tasks'>
  title: string
  description?: string
  teamId: string
  ownerId: string
}

export type HabitReminderSend = {
  kind: 'habit'
  reminderId: Id<'reminders'>
  habitId: Id<'habits'>
  title: string
  body: string
  ownerId: Id<'users'>
}

export type ReminderSend = TaskReminderSend | HabitReminderSend

const log = createConsoleLogger({ defaultMeta: { component: 'reminders' } })

/** `null`: the owner is gone, so the Reminder goes too. `'quiet'`: keep the Reminder, but this ring is not the owner's. */
type ReminderOwnerAtFire = { fireOwner: ReminderFireOwner; send: ReminderSend } | 'quiet' | null

const taskAtFire = async (
  ctx: MutationCtx,
  reminder: Doc<'reminders'>,
  taskId: Id<'tasks'>,
  fireAt: number,
): Promise<ReminderOwnerAtFire> => {
  const series = await loadSeries(ctx, taskId)
  if (!series || series.headTask.status === 'deleted') return null
  const head = series.headTask
  return {
    fireOwner: {
      kind: 'task',
      task: {
        archived: head.status === 'archived',
        complete: head.status === 'completed' || isDoneForDay(head, series.members, fireAt),
      },
    },
    send: {
      kind: 'task',
      reminderId: reminder._id,
      headTaskId: head._id as Id<'tasks'>,
      title: head.title ?? 'Untitled',
      ...(head.description !== undefined ? { description: head.description } : {}),
      teamId: head.teamId,
      ownerId: head.ownerId,
    },
  }
}

const habitAtFire = async (
  ctx: MutationCtx,
  reminder: Doc<'reminders'>,
  habitId: Id<'habits'>,
  fireAt: number,
): Promise<ReminderOwnerAtFire> => {
  const habit = await ctx.db.get(habitId)
  if (!habit) return null
  if (!(await isOrgMember(ctx, habit.ownerId, habit.orgId))) return 'quiet'
  const snapshot = await habitSnapshotAt(ctx, habit, fireAt)
  const period = periodCount(snapshot, fireAt, habit.timezone)
  return {
    fireOwner: { kind: 'habit', habit: snapshot, periodTimezone: habit.timezone },
    send: {
      kind: 'habit',
      reminderId: reminder._id,
      habitId: habit._id,
      title: habit.title,
      body: habitLedgerLine({
        rrule: habit.rrule,
        timezone: habit.timezone,
        count: period.count,
        target: period.target,
        periodStartMs: period.startMs,
      }),
      ownerId: habit.ownerId,
    },
  }
}

const ownerAtFire = (ctx: MutationCtx, reminder: Doc<'reminders'>, fireAt: number): Promise<ReminderOwnerAtFire> => {
  switch (reminder.owner.kind) {
    case 'task':
      return taskAtFire(ctx, reminder, reminder.owner.taskId, fireAt)
    case 'habit':
      return habitAtFire(ctx, reminder, reminder.owner.habitId, fireAt)
  }
}

const CLAIM_BATCH_SIZE = 100

const ringFor = async (
  ctx: MutationCtx,
  reminder: Doc<'reminders'>,
  cadence: Pick<Doc<'reminders'>, 'hour' | 'minute' | 'days'>,
  fireAt: number,
): Promise<ReminderSend | 'quiet' | null> => {
  try {
    const atFire = await ownerAtFire(ctx, reminder, fireAt)
    if (atFire === null || atFire === 'quiet') return atFire
    const fires =
      atFire.fireOwner.kind === 'task'
        ? taskReminderFires(atFire.fireOwner.task)
        : reminderFires(cadence, atFire.fireOwner, fireAt, reminder.timezone)
    return fires ? atFire.send : 'quiet'
  } catch (error) {
    log.error('Skipped a Reminder whose owner failed to evaluate', {
      reminderId: reminder._id,
      ownerKind: reminder.owner.kind,
      error,
    })
    return 'quiet'
  }
}

export const claimDueReminders = async (ctx: MutationCtx, nowMs: number): Promise<ReminderSend[]> => {
  const due = await ctx.db
    .query('reminders')
    // A Rung one-shot has no `nextFireAt`, which the index sorts below every number.
    .withIndex('by_nextFireAt', (q) => q.gte('nextFireAt', 0).lte('nextFireAt', nowMs))
    .take(CLAIM_BATCH_SIZE)

  const sends: ReminderSend[] = []
  for (const reminder of due) {
    const fireAt = reminder.nextFireAt
    if (fireAt === undefined) continue
    const cadence = pick(reminder, ['hour', 'minute', 'days'])
    const ring = await ringFor(ctx, reminder, cadence, fireAt)
    if (ring === null) {
      await ctx.db.delete(reminder._id)
      continue
    }
    const afterMs = Math.max(nowMs, fireAt)
    await ctx.db.patch(reminder._id, {
      nextFireAt:
        reminder.owner.kind === 'task'
          ? nextTaskReminderFireAt(
              { ...cadence, firstAt: reminder.firstAt, untilDone: isUntilDone(reminder) },
              afterMs,
              reminder.timezone,
            )
          : nextReminderFireAt(cadence, afterMs, reminder.timezone),
    })
    if (ring !== 'quiet') sends.push(ring)
  }
  return sends
}
