import { find, map, range } from 'lodash'
import { describe, expect, it } from 'vitest'
import {
  LIST_LAST_ACTIVITY_BACKFILL_KEY,
  runListLastActivityBackfillPage,
  type ListLastActivityBackfillArgs,
} from './backfillListLastActivity'

type FakeDoc = Record<string, unknown> & { _id: string }

const createMigrationCtx = (tables: { teams: FakeDoc[]; tasks: FakeDoc[] }) => {
  const data: Record<string, FakeDoc[]> = {
    teams: map(tables.teams, (doc) => ({ ...doc })),
    tasks: map(tables.tasks, (doc) => ({ ...doc })),
    migrationFlags: [],
  }
  const scheduled: ListLastActivityBackfillArgs[] = []
  const findDoc = (id: string) =>
    find(data.teams, { _id: id }) ?? find(data.tasks, { _id: id }) ?? find(data.migrationFlags, { _id: id })

  const ctx = {
    db: {
      query: (table: string) => ({
        paginate: async (opts: { numItems: number; cursor: string | null }) => {
          const docs = data[table]
          const start = opts.cursor === null ? 0 : Number(opts.cursor)
          const page = docs.slice(start, start + opts.numItems)
          const nextStart = start + page.length
          return { page, isDone: nextStart >= docs.length, continueCursor: String(nextStart) }
        },
        withIndex: (_name: string, indexFn: (q: { eq: (f: string, v: unknown) => unknown }) => unknown) => {
          let keyValue: unknown
          indexFn({
            eq: (_field, value) => {
              keyValue = value
              return {}
            },
          })
          return { unique: async () => find(data[table], { key: keyValue }) ?? null }
        },
      }),
      get: async (id: string) => findDoc(id) ?? null,
      patch: async (id: string, patch: Record<string, unknown>) => {
        const target = findDoc(id)
        if (!target) throw new Error(`patch on missing doc ${id}`)
        Object.assign(target, patch)
      },
      insert: async (table: string, doc: Record<string, unknown>) => {
        const inserted = { ...doc, _id: `${table}_${data[table].length}` }
        data[table].push(inserted)
        return inserted._id
      },
    },
    scheduler: {
      runAfter: async (_delay: number, _fn: unknown, args: ListLastActivityBackfillArgs) => {
        scheduled.push(args)
      },
    },
    _data: data,
  }

  const runToCompletion = async () => {
    await runListLastActivityBackfillPage(ctx as never, { phase: 'tasks', cursor: null })
    while (scheduled.length > 0) {
      await runListLastActivityBackfillPage(ctx as never, scheduled.shift()!)
    }
  }
  const lastActivity = (teamId: string) => find(data.teams, { _id: teamId })?.lastActivityAt

  return { ctx, runToCompletion, lastActivity }
}

describe('List last activity backfill', () => {
  it('stamps each List from its Tasks’ latest update, and a List without Tasks from its creation time', async () => {
    const { ctx, runToCompletion, lastActivity } = createMigrationCtx({
      teams: [
        { _id: 'team_busy', _creationTime: 10 },
        { _id: 'team_empty', _creationTime: 20 },
        { _id: 'team_old_rows', _creationTime: 30 },
      ],
      tasks: [
        // 150 rows so the Tasks walk spans two pages and the max carries across them.
        ...map(range(149), (i) => ({ _id: `t${i}`, teamId: 'team_busy', _creationTime: 100, updatedAt: 1000 + i })),
        { _id: 'late', teamId: 'team_busy', _creationTime: 100, updatedAt: 500 },
        { _id: 'no_updated_at', teamId: 'team_old_rows', _creationTime: 700 },
        { _id: 'orphan', teamId: 'team_deleted', _creationTime: 100, updatedAt: 9000 },
      ],
    })

    await runToCompletion()

    expect(lastActivity('team_busy')).toBe(1148)
    expect(lastActivity('team_old_rows')).toBe(700)
    expect(lastActivity('team_empty')).toBe(20)
    expect(ctx._data.migrationFlags).toEqual([
      expect.objectContaining({ key: LIST_LAST_ACTIVITY_BACKFILL_KEY, done: true }),
    ])
  })

  it('never lowers a stamp a live Task write already made', async () => {
    const { runToCompletion, lastActivity } = createMigrationCtx({
      teams: [{ _id: 'team_a', _creationTime: 10, lastActivityAt: 5000 }],
      tasks: [{ _id: 't1', teamId: 'team_a', _creationTime: 100, updatedAt: 1000 }],
    })

    await runToCompletion()

    expect(lastActivity('team_a')).toBe(5000)
  })
})
