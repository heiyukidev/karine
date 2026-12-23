import { find, map } from 'lodash'
import { describe, expect, it } from 'vitest'
import {
  DARK_APPEARANCE_MIGRATION_KEY,
  runDarkAppearanceMigrationPage,
  type DarkAppearanceMigrationArgs,
} from './darkAppearanceForExistingUsers'

type FakeDoc = Record<string, unknown> & { _id: string }

const createMigrationCtx = (users: FakeDoc[]) => {
  const data: Record<string, FakeDoc[]> = { users: map(users, (doc) => ({ ...doc })), migrationFlags: [] }
  const scheduled: DarkAppearanceMigrationArgs[] = []
  const findDoc = (id: string) => find(data.users, { _id: id }) ?? find(data.migrationFlags, { _id: id })

  const ctx = {
    db: {
      query: (table: string) => ({
        paginate: async (opts: { numItems: number; cursor: string | null }) => {
          const start = opts.cursor === null ? 0 : Number(opts.cursor)
          const page = data[table].slice(start, start + opts.numItems)
          const nextStart = start + page.length
          return { page, isDone: nextStart >= data[table].length, continueCursor: String(nextStart) }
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
      patch: async (id: string, patch: Record<string, unknown>) => {
        Object.assign(findDoc(id)!, patch)
      },
      insert: async (table: string, doc: Record<string, unknown>) => {
        data[table].push({ ...doc, _id: `${table}_${data[table].length}` })
      },
    },
    scheduler: {
      runAfter: async (_delay: number, _fn: unknown, args: DarkAppearanceMigrationArgs) => {
        scheduled.push(args)
      },
    },
  }

  const runToCompletion = async (args: Omit<DarkAppearanceMigrationArgs, 'cursor'>) => {
    await runDarkAppearanceMigrationPage(ctx as never, { ...args, cursor: null })
    while (scheduled.length > 0) {
      await runDarkAppearanceMigrationPage(ctx as never, scheduled.shift()!)
    }
  }
  const appearance = (id: string) => find(data.users, { _id: id })?.appearance

  return { data, runToCompletion, appearance }
}

describe('dark appearance for existing users', () => {
  const users = [
    { _id: 'old', _creationTime: 10 },
    { _id: 'old_chose_light', _creationTime: 20, appearance: 'light' },
    { _id: 'new', _creationTime: 1000 },
    ...map(Array.from({ length: 150 }), (_, i) => ({ _id: `old_${i}`, _creationTime: 30 + i })),
  ]

  it('moves accounts from before the cutoff to dark, keeps a chosen appearance and leaves new sign-ups light', async () => {
    const { data, runToCompletion, appearance } = createMigrationCtx(users)
    await runToCompletion({ createdBefore: 500, dryRun: false })

    expect(appearance('old')).toBe('dark')
    expect(appearance('old_149')).toBe('dark')
    expect(appearance('old_chose_light')).toBe('light')
    expect(appearance('new')).toBeUndefined()
    expect(find(data.migrationFlags, { key: DARK_APPEARANCE_MIGRATION_KEY })?.done).toBe(true)
  })

  it('changes nothing and sets no flag on a dry run', async () => {
    const { data, runToCompletion, appearance } = createMigrationCtx(users)
    await runToCompletion({ createdBefore: 500, dryRun: true })

    expect(appearance('old')).toBeUndefined()
    expect(data.migrationFlags).toHaveLength(0)
  })
})
