import { cloneDeep, filter, find, range } from 'lodash'
import { describe, expect, it } from 'vitest'
import { listLinksForTask } from '../lib/habitLinks'
import { listTaskReminders } from '../lib/reminders'
import { baseTeam, baseUser, createMultiTableMockCtx, dueTime, timezone } from '../tasks.interactions.fixture.test'
import {
  checkSeriesPeels,
  classifySeriesRoot,
  collectRootIds,
  peelSeriesRoot,
  scanSeriesRoots,
  tallyRoots,
} from './seriesToHabit'

const DAY_MS = 24 * 60 * 60 * 1000
const INTERVAL_START = dueTime - 7 * DAY_MS
const MALFORMED_ROOT = 'not a convex id'

const seriesHead = (id: string, recurrence: Record<string, unknown>, patch: Record<string, unknown> = {}) => ({
  _id: id,
  title: `Series ${id}`,
  status: 'active',
  priority: 'none',
  ownerId: baseUser._id,
  teamId: baseTeam._id,
  dueTime,
  recurrence: { timezone, isActive: true, ...recurrence },
  tracking: { trackingIntervals: [{ startAt: INTERVAL_START }] },
  ...patch,
})

const pastMember = (id: string, rootTaskId: string, rrule: string, at = INTERVAL_START) => ({
  _id: id,
  title: `Series ${rootTaskId}`,
  status: 'completed',
  priority: 'none',
  ownerId: baseUser._id,
  teamId: baseTeam._id,
  dueTime: at,
  originalOccurrenceDueTime: at,
  completedAt: at,
  recurrence: { rrule, timezone, isActive: false, rootTaskId, previousTaskId: rootTaskId },
  tracking: { trackingIntervals: [{ startAt: INTERVAL_START }] },
})

/** A Series that has completed its first occurrence: the root is history and a later member is the live head. */
const advancedSeries = (rootId: string, headId: string, { keepRoot = true } = {}) => [
  ...(keepRoot
    ? [
        {
          ...pastMember(rootId, rootId, 'FREQ=DAILY'),
          recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: false },
        },
      ]
    : []),
  seriesHead(
    headId,
    { rrule: 'FREQ=DAILY', rootTaskId: rootId, previousTaskId: rootId },
    { title: `Series ${rootId}` },
  ),
]

const taskReminder = (id: string, taskId: string) => ({
  _id: id,
  owner: { kind: 'task', taskId },
  userId: baseUser._id,
  hour: 8,
  minute: 30,
  days: { kind: 'every_day' },
  timezone,
  nextFireAt: dueTime + DAY_MS,
})

const BASE_TASKS = [
  seriesHead('paused', { rrule: 'FREQ=WEEKLY;BYDAY=MO,WE', isActive: false }),
  pastMember('paused_past', 'paused', 'FREQ=WEEKLY;BYDAY=MO,WE'),
  seriesHead('daily', { rrule: 'FREQ=DAILY' }, { tracking: undefined }),
  seriesHead('capped_end', { rrule: 'FREQ=DAILY', endAt: dueTime + 1000 }),
  seriesHead('capped_count', { rrule: 'FREQ=DAILY;COUNT=10' }),
  seriesHead('capped_until', { rrule: 'FREQ=WEEKLY;UNTIL=20991231T000000Z' }),
  seriesHead('hourly', { rrule: 'FREQ=HOURLY;INTERVAL=4' }),
  seriesHead(
    'google',
    { rrule: 'FREQ=DAILY' },
    { googleEvent: { eventId: 'evt_1', calendarId: 'cal_1' }, tracking: undefined },
  ),
  seriesHead('archived', { rrule: 'FREQ=DAILY' }, { status: 'archived' }),
  { _id: 'one_off', title: 'One-off', status: 'active', ownerId: baseUser._id, teamId: baseTeam._id },
]

const createMigrationCtx = (extra: Record<string, any[]> = {}, tasks: any[] = BASE_TASKS) => {
  const ctx = createMultiTableMockCtx({
    users: [baseUser],
    teams: [baseTeam],
    tasks,
    habits: [],
    habitChecks: [],
    habitLinks: [],
    reminders: [],
    seriesPeels: [],
    ...extra,
  })
  const query = ctx.db.query
  const get = ctx.db.get
  const db = ctx.db as typeof ctx.db & { query: (table: string) => any }
  db.query = (table: string) => ({
    ...query(table),
    paginate: async (opts: { numItems: number; cursor: string | null }) => {
      const rows = ctx._data[table] ?? []
      const start = opts.cursor === null ? 0 : Number(opts.cursor)
      const page = rows.slice(start, start + opts.numItems)
      return { page, isDone: start + page.length >= rows.length, continueCursor: String(start + page.length) }
    },
  })
  db.get = async (id: any) => {
    if (id === MALFORMED_ROOT) throw new Error(`Invalid ID: ${id}`)
    return await get(id)
  }
  return ctx
}

type MigrationCtx = ReturnType<typeof createMigrationCtx>

const allRootIds = async (ctx: MigrationCtx) =>
  await collectRootIds(async (args) => await scanSeriesRoots(ctx as never, args))

const dryRun = async (ctx: MigrationCtx) => {
  const nowMs = Date.now()
  return await tallyRoots(
    await allRootIds(ctx),
    async (rootTaskId) => await classifySeriesRoot(ctx as never, { rootTaskId, nowMs }),
  )
}

const run = async (ctx: MigrationCtx) => {
  const nowMs = Date.now()
  return await tallyRoots(
    await allRootIds(ctx),
    async (rootTaskId) => await peelSeriesRoot(ctx as never, { rootTaskId, nowMs }),
  )
}

const check = async (ctx: MigrationCtx) => await checkSeriesPeels(ctx as never, { cursor: null })

const task = (ctx: MigrationCtx, id: string) => find(ctx._data.tasks, (row) => row._id === id)

const linkOf = (ctx: MigrationCtx, taskId: string) =>
  find(ctx._data.habitLinks, (row) => row.taskId === taskId && !row.counting)

const habitFor = (ctx: MigrationCtx, taskId: string) =>
  find(ctx._data.habits, (row) => row._id === linkOf(ctx, taskId)?.habitId)

describe('Series to Habit migration', () => {
  it('dry run counts what would peel and what stays by reason without writing', async () => {
    const ctx = createMigrationCtx()
    const before = cloneDeep(ctx._data)

    const tally = await dryRun(ctx)

    expect(tally.roots).toBe(8)
    expect(tally.peel).toEqual({ total: 2, active: 1, ended: 1 })
    expect(tally.alreadyPeeled).toBe(0)
    expect(tally.stay).toMatchObject({ capped: 3, subdaily: 1, google_linked: 1, archived: 1 })
    expect(tally.failed).toEqual({ total: 0, sample: [] })
    expect(ctx._data).toEqual(before)
  })

  it('peels an eligible Paused Series into an Ended Habit with target 1 and no checks', async () => {
    const ctx = createMigrationCtx()

    const tally = await run(ctx)

    expect(tally.peel).toEqual({ total: 2, active: 1, ended: 1 })
    expect(habitFor(ctx, 'paused')).toMatchObject({
      ownerId: baseUser._id,
      orgId: baseTeam.orgId,
      title: 'Series paused',
      rrule: 'FREQ=WEEKLY;INTERVAL=1',
      target: 1,
      timezone,
      phase: 'ended',
    })
    expect(habitFor(ctx, 'daily')).toMatchObject({ rrule: 'FREQ=DAILY;INTERVAL=1', target: 1, phase: 'active' })
    expect(ctx._data.habitChecks).toEqual([])
    expect(ctx._data.reminders).toEqual([])
    expect(linkOf(ctx, 'paused')).toMatchObject({ ownerId: baseUser._id, counting: false })
    expect(task(ctx, 'paused')?.recurrence).toBeUndefined()
    expect(task(ctx, 'paused')?.tracking).toBeUndefined()
    expect(task(ctx, 'paused_past')?.recurrence).toMatchObject({ rootTaskId: 'paused', isActive: false })
    expect(task(ctx, 'paused_past')?.tracking).toEqual({ trackingIntervals: [{ startAt: INTERVAL_START }] })
  })

  it('leaves capped, sub-daily, Google-linked and Archived Series as Task Recurrence', async () => {
    const ctx = createMigrationCtx()
    const stayIds = ['capped_end', 'capped_count', 'capped_until', 'hourly', 'google', 'archived']
    const before = cloneDeep(filter(ctx._data.tasks, (row) => stayIds.includes(row._id)))

    await run(ctx)

    expect(filter(ctx._data.tasks, (row) => stayIds.includes(row._id))).toEqual(before)
    stayIds.forEach((id) => expect(linkOf(ctx, id)).toBeUndefined())
    expect(ctx._data.habits).toHaveLength(2)
  })

  it('changes nothing on a second run and reports the roots as already peeled', async () => {
    const ctx = createMigrationCtx()
    await run(ctx)
    const afterFirst = cloneDeep(ctx._data)

    const second = await run(ctx)

    expect(second.peel.total).toBe(0)
    expect(second.alreadyPeeled).toBe(2)
    expect(ctx._data).toEqual(afterFirst)
    expect((await dryRun(ctx)).peel.total).toBe(0)
  })

  it('keeps a Task Reminder and Habit links on a head that is not the Series root', async () => {
    const ctx = createMigrationCtx(
      {
        habits: [{ _id: 'habit_walk', ownerId: baseUser._id, orgId: baseTeam.orgId, title: 'Walk', phase: 'active' }],
        habitLinks: [
          { _id: 'link_walk', ownerId: baseUser._id, habitId: 'habit_walk', taskId: 'walk', counting: true },
        ],
        reminders: [taskReminder('rem_walk', 'walk')],
      },
      advancedSeries('walk', 'walk_2'),
    )
    const remindersBefore = await listTaskReminders(ctx as never, baseUser as never, 'walk_2')
    const nextFireAt = ctx._data.reminders[0].nextFireAt
    expect(remindersBefore).toEqual([
      { _id: 'rem_walk', hour: 8, minute: 30, days: { kind: 'every_day' }, at: nextFireAt, untilDone: true },
    ])

    const tally = await run(ctx)

    expect(tally.peel.total).toBe(1)
    expect(task(ctx, 'walk_2')?.recurrence).toBeUndefined()
    expect(await listTaskReminders(ctx as never, baseUser as never, 'walk_2')).toEqual(remindersBefore)
    expect(ctx._data.reminders[0].nextFireAt).toBe(nextFireAt)
    const links = await listLinksForTask(ctx as never, baseUser as never, 'walk_2')
    expect(links).toHaveLength(2)
    expect(find(links, { habitId: 'habit_walk' })).toMatchObject({ counting: true })
    expect(find(links, (link) => link.habitId !== 'habit_walk')).toMatchObject({ counting: false })
    expect((await check(ctx)).problems).toEqual([])
  })

  it('peels a Series with years of completed occurrences in one root transaction', { timeout: 30_000 }, async () => {
    const members = range(1500).map((n) => pastMember(`long_${n}`, 'long', 'FREQ=DAILY', dueTime - (n + 1) * DAY_MS))
    const ctx = createMigrationCtx({}, [
      {
        ...pastMember('long', 'long', 'FREQ=DAILY', dueTime - 1501 * DAY_MS),
        recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: false },
      },
      ...members,
      seriesHead('long_head', { rrule: 'FREQ=DAILY', rootTaskId: 'long', previousTaskId: 'long_0' }),
    ])

    const tally = await run(ctx)

    expect(tally).toMatchObject({ roots: 1, peel: { total: 1, active: 1 }, failed: { total: 0 } })
    expect(task(ctx, 'long_head')?.recurrence).toBeUndefined()
    expect(task(ctx, 'long_0')?.recurrence).toMatchObject({ rootTaskId: 'long' })
  })

  it('peels a Series whose root Task is gone and moves its Reminder to the live head', async () => {
    const ctx = createMigrationCtx({ reminders: [taskReminder('rem_gone', 'gone')] }, [
      pastMember('gone_past', 'gone', 'FREQ=DAILY'),
      ...advancedSeries('gone', 'gone_head', { keepRoot: false }),
    ])

    const tally = await run(ctx)

    expect(tally).toMatchObject({ roots: 1, peel: { total: 1 }, failed: { total: 0 } })
    expect(habitFor(ctx, 'gone_head')).toMatchObject({ phase: 'active', target: 1 })
    expect(await listTaskReminders(ctx as never, baseUser as never, 'gone_head')).toHaveLength(1)
    expect((await check(ctx)).problems).toEqual([])
  })

  it('reports a root that throws as failed with its id and still peels every other root', async () => {
    const ctx = createMigrationCtx({}, [
      ...BASE_TASKS,
      seriesHead('bad_member', { rrule: 'FREQ=DAILY', rootTaskId: MALFORMED_ROOT }),
    ])

    const dry = await dryRun(ctx)
    const tally = await run(ctx)

    for (const result of [dry, tally]) {
      expect(result.failed.total).toBe(1)
      expect(result.failed.sample).toEqual([{ rootTaskId: MALFORMED_ROOT, error: `Invalid ID: ${MALFORMED_ROOT}` }])
      expect(result.peel.total).toBe(2)
      expect(result.roots).toBe(9)
    }
    expect(task(ctx, 'bad_member')?.recurrence).toMatchObject({ rrule: 'FREQ=DAILY' })
  })

  it('check counts one peeled Habit per root and flags a live head that still carries Recurrence or tracking', async () => {
    const ctx = createMigrationCtx()
    const tally = await run(ctx)

    const clean = await check(ctx)
    expect(clean.peeled).toBe(tally.peel.total)
    expect(clean.problems).toEqual([])

    const head = task(ctx, 'daily')!
    head.recurrence = { rrule: 'FREQ=DAILY', timezone, isActive: true }
    head.tracking = { trackingIntervals: [{ startAt: INTERVAL_START }] }

    const dirty = await check(ctx)
    expect(dirty.problems).toEqual([
      { rootTaskId: 'daily', headTaskId: 'daily', problem: 'head_has_recurrence' },
      { rootTaskId: 'daily', headTaskId: 'daily', problem: 'head_has_tracking' },
    ])
  })

  it('check flags a Habit whose phase or fields drift from the peel, and rows left on the Series root', async () => {
    const ctx = createMigrationCtx({}, [...BASE_TASKS, ...advancedSeries('walk', 'walk_2')])
    await run(ctx)
    habitFor(ctx, 'paused')!.phase = 'active'
    habitFor(ctx, 'daily')!.target = 3
    ctx._data.reminders.push(taskReminder('rem_late', 'walk'))

    const { problems } = await check(ctx)

    expect(problems).toEqual(
      expect.arrayContaining([
        { rootTaskId: 'paused', headTaskId: 'paused', problem: 'habit_phase' },
        { rootTaskId: 'daily', headTaskId: 'daily', problem: 'habit_fields' },
        { rootTaskId: 'walk', headTaskId: 'walk_2', problem: 'reminder_on_root' },
      ]),
    )
    expect(problems).toHaveLength(3)
  })
})
