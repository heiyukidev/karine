import { v } from 'convex/values'
import { internalMutation, type MutationCtx } from '../_generated/server'
import { internal } from '../_generated/api'

export const DARK_APPEARANCE_MIGRATION_KEY = 'darkAppearanceForExistingUsers_v1'

const PAGE_SIZE = 100

export type DarkAppearanceMigrationArgs = {
  /** Only accounts created before this time move to dark; later sign-ups keep the light default. */
  createdBefore: number
  dryRun: boolean
  cursor?: string | null
  changed?: number
}

/**
 * The web app turned light by default. People who signed up before that were used to dark, so each of them without a
 * chosen appearance gets dark. A choice already made is kept.
 */
export const runDarkAppearanceMigrationPage = async (
  ctx: MutationCtx,
  args: DarkAppearanceMigrationArgs,
): Promise<void> => {
  const page = await ctx.db.query('users').paginate({ numItems: PAGE_SIZE, cursor: args.cursor ?? null })
  let changed = args.changed ?? 0
  for (const user of page.page) {
    if (user.appearance !== undefined || user._creationTime >= args.createdBefore) continue
    changed += 1
    if (!args.dryRun) await ctx.db.patch(user._id, { appearance: 'dark' })
  }

  if (!page.isDone) {
    await ctx.scheduler.runAfter(0, internal.migrations.darkAppearanceForExistingUsers.runPage, {
      ...args,
      cursor: page.continueCursor,
      changed,
    })
    return
  }

  console.log(`${args.dryRun ? '[dry run] would move' : 'moved'} ${changed} users to dark appearance`)
  if (args.dryRun) return

  const existing = await ctx.db
    .query('migrationFlags')
    .withIndex('by_key', (q) => q.eq('key', DARK_APPEARANCE_MIGRATION_KEY))
    .unique()
  if (existing) {
    await ctx.db.patch(existing._id, { done: true })
  } else {
    await ctx.db.insert('migrationFlags', { key: DARK_APPEARANCE_MIGRATION_KEY, done: true })
  }
}

const migrationArgs = {
  createdBefore: v.number(),
  dryRun: v.boolean(),
  cursor: v.optional(v.union(v.string(), v.null())),
  changed: v.optional(v.number()),
}

/** One page of the dark appearance migration. Schedules itself until done, then sets migrationFlags. */
export const runPage = internalMutation({
  args: migrationArgs,
  handler: runDarkAppearanceMigrationPage,
})

/**
 * Run once after deploy, dry run first, with the deploy time in ms:
 * `npx convex run migrations/darkAppearanceForExistingUsers:kickoff '{"createdBefore": 1763400000000, "dryRun": true}'`
 */
export const kickoff = internalMutation({
  args: { createdBefore: v.number(), dryRun: v.boolean() },
  handler: async (ctx, args) => {
    await ctx.scheduler.runAfter(0, internal.migrations.darkAppearanceForExistingUsers.runPage, {
      ...args,
      cursor: null,
      changed: 0,
    })
  },
})
