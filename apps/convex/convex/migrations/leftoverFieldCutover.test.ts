import { filter, find, forEach, map, toPairs } from 'lodash'
import { describe, expect, it } from 'vitest'
import {
  LEFTOVER_FIELD_CUTOVER_KEY,
  migrateLeftoverTaskDocument,
  runLeftoverFieldCutoverPage,
} from './leftoverFieldCutover'

const DAILY_DUE = Date.UTC(2026, 0, 14, 12, 0, 0)
const INTERVAL_START = Date.UTC(2026, 0, 1, 8, 0, 0)
const EXCEPTION_DAY = Date.UTC(2026, 0, 15, 0, 0, 0)
const WEEKLY_WEDNESDAY_DUE = Date.UTC(2026, 0, 7, 12, 0, 0)
const THURSDAY_DAY = Date.UTC(2026, 0, 8, 0, 0, 0)

describe('migrateLeftoverTaskDocument', () => {
  it('rewrites leftover nest habit intervals onto tracking and unsets leftover keys', () => {
    const next = migrateLeftoverTaskDocument({
      isTemplate: false,
      dueTime: DAILY_DUE,
      habit: {
        trackingStartAt: INTERVAL_START,
        trackingIntervals: [{ startAt: INTERVAL_START }],
        isEnabled: true,
        endedAt: 1,
      },
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        skipBefore: 99,
      },
    })

    expect(next.tracking).toEqual({ trackingIntervals: [{ startAt: INTERVAL_START }] })
    expect(next).not.toHaveProperty('habit')
    expect(next).not.toHaveProperty('isTemplate')
    expect(next.recurrence).toEqual({
      rrule: 'FREQ=DAILY',
      timezone: 'UTC',
      isActive: true,
    })
    expect(next.recurrence).not.toHaveProperty('skipBefore')
    expect(next.recurrence).not.toHaveProperty('exceptionDates')
    expect(next.unresolvedExceptionDates).toEqual([])
  })

  it('maps leftover Tracking Start to one open interval and does not invent a migration-time interval', () => {
    const withStart = migrateLeftoverTaskDocument({
      habit: { trackingStartAt: INTERVAL_START },
    })
    const neither = migrateLeftoverTaskDocument({
      habit: {},
    })
    const oneOff = migrateLeftoverTaskDocument({
      isTemplate: false,
    })

    expect(withStart.tracking).toEqual({ trackingIntervals: [{ startAt: INTERVAL_START }] })
    expect(neither.tracking).toBeUndefined()
    expect(neither).not.toHaveProperty('habit')
    expect(oneOff.tracking).toBeUndefined()
    expect(oneOff).not.toHaveProperty('isTemplate')
  })

  it('omits tracking on Google-linked rows even when leftover nest habit is present', () => {
    const next = migrateLeftoverTaskDocument({
      googleEvent: { eventId: 'evt_1' },
      habit: { trackingStartAt: INTERVAL_START, trackingIntervals: [{ startAt: INTERVAL_START }] },
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
    })

    expect(next.tracking).toBeUndefined()
    expect(next).not.toHaveProperty('habit')
  })

  it('promotes leftover Exception Dates onto Exception Occurrences', () => {
    const next = migrateLeftoverTaskDocument({
      dueTime: DAILY_DUE,
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        exceptionDates: [EXCEPTION_DAY],
      },
    })

    expect(next.recurrence?.exceptionOccurrences).toContain(Date.UTC(2026, 0, 15, 12, 0, 0))
    expect(next.recurrence).not.toHaveProperty('exceptionDates')
    expect(next.unresolvedExceptionDates).toEqual([])
  })

  it('keeps unresolved leftover Exception Dates and does not stuff day-start into Exception Occurrences', () => {
    const next = migrateLeftoverTaskDocument({
      dueTime: WEEKLY_WEDNESDAY_DUE,
      recurrence: {
        rrule: 'FREQ=WEEKLY;BYDAY=WE',
        timezone: 'UTC',
        isActive: true,
        exceptionDates: [THURSDAY_DAY],
      },
    })

    expect(next.recurrence?.exceptionDates).toEqual([THURSDAY_DAY])
    expect(next.recurrence?.exceptionOccurrences ?? []).toEqual([])
    expect(next.unresolvedExceptionDates).toEqual([THURSDAY_DAY])
  })
})

type FakeDoc = Record<string, unknown> & { _id: string }

/** Fake MutationCtx with Convex patch semantics: `undefined` values delete the key. */
const createMigrationCtx = (initialDocs: FakeDoc[], pageSize = 100) => {
  const tasks = map(initialDocs, (doc) => ({ ...doc }))
  const migrationFlags: FakeDoc[] = []
  const scheduled: Array<{ cursor: string | null }> = []

  const applyPatch = (doc: FakeDoc, patch: Record<string, unknown>) => {
    forEach(toPairs(patch), ([key, value]) => {
      if (value === undefined) delete doc[key]
      else doc[key] = value
    })
  }

  const ctx = {
    db: {
      query: (table: string) => {
        if (table === 'migrationFlags') {
          return {
            withIndex: (_name: string, indexFn: (q: { eq: (f: string, v: unknown) => unknown }) => unknown) => {
              let keyValue: unknown
              indexFn({
                eq: (_field: string, value: unknown) => {
                  keyValue = value
                  return { eq: () => ({}) }
                },
              })
              return {
                unique: async () => find(migrationFlags, (flag) => flag.key === keyValue) ?? null,
              }
            },
          }
        }
        return {
          paginate: async (opts: { numItems: number; cursor: string | null }) => {
            const start = opts.cursor === null ? 0 : Number(opts.cursor)
            const page = tasks.slice(start, start + opts.numItems)
            const nextStart = start + page.length
            return {
              page,
              isDone: nextStart >= tasks.length,
              continueCursor: String(nextStart),
            }
          },
        }
      },
      get: async (id: string) => find(tasks, (task) => task._id === id) ?? null,
      patch: async (id: string, patch: Record<string, unknown>) => {
        const target = find(tasks, (task) => task._id === id) ?? find(migrationFlags, (flag) => flag._id === id)
        if (!target) throw new Error(`patch on missing doc ${id}`)
        applyPatch(target, patch)
      },
      insert: async (table: string, doc: Record<string, unknown>) => {
        const inserted = { ...doc, _id: `${table}_${migrationFlags.length + tasks.length}` }
        if (table === 'migrationFlags') migrationFlags.push(inserted)
        else tasks.push(inserted)
        return inserted._id
      },
    },
    scheduler: {
      runAfter: async (_delay: number, _fn: unknown, args: { cursor: string | null }) => {
        scheduled.push(args)
      },
    },
    _tasks: tasks,
    _migrationFlags: migrationFlags,
    _scheduled: scheduled,
    _pageSize: pageSize,
  }
  return ctx
}

const runCutoverToCompletion = async (ctx: ReturnType<typeof createMigrationCtx>) => {
  await runLeftoverFieldCutoverPage(ctx as never, { cursor: null })
  while (ctx._scheduled.length > 0) {
    const next = ctx._scheduled.shift()!
    await runLeftoverFieldCutoverPage(ctx as never, next)
  }
}

describe('runLeftoverFieldCutoverPage (DB shapes)', () => {
  it('converts a leftover nest-habit row to the domain shape and unsets every leftover key', async () => {
    const ctx = createMigrationCtx([
      {
        _id: 't1',
        status: 'active',
        isTemplate: false,
        dueTime: DAILY_DUE,
        habit: { trackingStartAt: INTERVAL_START, isEnabled: true, endedAt: 5 },
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone: 'UTC',
          isActive: true,
          skipBefore: 99,
          exceptionDates: [],
        },
      },
    ])

    await runCutoverToCompletion(ctx)

    const migrated = ctx._tasks[0]
    expect(migrated.tracking).toEqual({ trackingIntervals: [{ startAt: INTERVAL_START }] })
    expect(migrated).not.toHaveProperty('habit')
    expect(migrated).not.toHaveProperty('isTemplate')
    expect(migrated.recurrence).toEqual({ rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true })
  })

  it('promotes leftover Exception Dates to Exception Occurrences on the stored row', async () => {
    const ctx = createMigrationCtx([
      {
        _id: 't1',
        status: 'active',
        dueTime: DAILY_DUE,
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone: 'UTC',
          isActive: true,
          exceptionDates: [EXCEPTION_DAY],
        },
      },
    ])

    await runCutoverToCompletion(ctx)

    const recurrence = ctx._tasks[0].recurrence as { exceptionOccurrences?: number[] }
    expect(recurrence.exceptionOccurrences).toContain(Date.UTC(2026, 0, 15, 12, 0, 0))
    expect(recurrence).not.toHaveProperty('exceptionDates')
  })

  it('keeps unresolved leftover Exception Dates on the row (they block the schema narrow)', async () => {
    const ctx = createMigrationCtx([
      {
        _id: 't1',
        status: 'active',
        dueTime: WEEKLY_WEDNESDAY_DUE,
        recurrence: {
          rrule: 'FREQ=WEEKLY;BYDAY=WE',
          timezone: 'UTC',
          isActive: true,
          exceptionDates: [THURSDAY_DAY],
        },
      },
    ])

    await runCutoverToCompletion(ctx)

    const recurrence = ctx._tasks[0].recurrence as { exceptionDates?: number[]; exceptionOccurrences?: number[] }
    expect(recurrence.exceptionDates).toEqual([THURSDAY_DAY])
    expect(recurrence.exceptionOccurrences ?? []).toEqual([])
  })

  it('drops tracking and nest habit from Google-linked rows', async () => {
    const ctx = createMigrationCtx([
      {
        _id: 't1',
        status: 'active',
        googleEvent: { eventId: 'evt_1', calendarId: 'cal_1' },
        habit: { trackingStartAt: INTERVAL_START },
        tracking: { trackingIntervals: [{ startAt: INTERVAL_START }] },
        recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
      },
    ])

    await runCutoverToCompletion(ctx)

    expect(ctx._tasks[0]).not.toHaveProperty('tracking')
    expect(ctx._tasks[0]).not.toHaveProperty('habit')
  })

  it('is idempotent: a second full run leaves migrated rows unchanged', async () => {
    const ctx = createMigrationCtx([
      {
        _id: 't1',
        status: 'active',
        isTemplate: true,
        dueTime: DAILY_DUE,
        habit: { trackingStartAt: INTERVAL_START },
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone: 'UTC',
          isActive: true,
          skipBefore: 1,
          exceptionDates: [EXCEPTION_DAY],
        },
      },
      { _id: 't2', status: 'active', title: 'one-off' },
    ])

    await runCutoverToCompletion(ctx)
    const afterFirstRun = JSON.parse(JSON.stringify(ctx._tasks))

    await runCutoverToCompletion(ctx)
    expect(JSON.parse(JSON.stringify(ctx._tasks))).toEqual(afterFirstRun)
  })

  it('leaves already-domain rows untouched and marks the migration flag done', async () => {
    const domainRow = {
      _id: 't1',
      status: 'active',
      dueTime: DAILY_DUE,
      tracking: { trackingIntervals: [{ startAt: INTERVAL_START }] },
      recurrence: {
        rrule: 'FREQ=DAILY',
        timezone: 'UTC',
        isActive: true,
        exceptionOccurrences: [DAILY_DUE],
      },
    }
    const ctx = createMigrationCtx([{ ...domainRow, recurrence: { ...domainRow.recurrence } }])

    await runCutoverToCompletion(ctx)

    expect(JSON.parse(JSON.stringify(ctx._tasks[0]))).toEqual(JSON.parse(JSON.stringify(domainRow)))
    expect(filter(ctx._migrationFlags, { key: LEFTOVER_FIELD_CUTOVER_KEY, done: true })).toHaveLength(1)
  })

  it('walks multiple pages before setting the flag', async () => {
    const rows = map(Array.from({ length: 150 }), (_value, index) => ({
      _id: `t${index}`,
      status: 'active',
      isTemplate: false,
    }))
    const ctx = createMigrationCtx(rows)

    await runCutoverToCompletion(ctx)

    forEach(ctx._tasks, (task) => expect(task).not.toHaveProperty('isTemplate'))
    expect(filter(ctx._migrationFlags, { key: LEFTOVER_FIELD_CUTOVER_KEY, done: true })).toHaveLength(1)
  })
})
