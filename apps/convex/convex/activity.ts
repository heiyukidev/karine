import { ConvexError, v, type Infer } from 'convex/values'
import { compact, filter, includes, isArray, isString, map, trim, uniq } from 'lodash'
import { occurrenceWriteArgs } from '@karine/types/series'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, mutation, query, type QueryCtx } from './_generated/server'
import { recordActivity, recordTaskWrites, recordWrite } from './lib/activity'
import { findCurrentUser, resolveUser } from './lib/auth'
import { findTask } from './lib/receiptWrites'
import { BULK_TASK_WRITE_LIMIT, BULK_TASK_WRITE_TOOL_NAMES } from './lib/taskToolCatalog'
import { executeTaskTool, type ExecuteTaskToolOptions } from './lib/taskToolExecutor'
import { effectsView, runUndo } from './undo'

/** Rows `listForCurrentUser` answers, newest first. */
const ACTIVITY_PAGE = 50
const MAX_AGENT_NAME_LENGTH = 60

const activityRowValidator = v.object({
  _id: v.id('activity'),
  at: v.number(),
  actor: v.union(
    v.object({ kind: v.literal('you') }),
    v.object({ kind: v.literal('mcp'), name: v.string() }),
    v.object({ kind: v.literal('contact'), name: v.string() }),
  ),
  summary: v.string(),
  rows: v.array(v.object({ taskId: v.string(), title: v.string(), gone: v.boolean() })),
  moreCount: v.number(),
  hasUndo: v.boolean(),
  undone: v.boolean(),
  undoneLine: v.union(v.string(), v.null()),
})

const toRowView = async (ctx: QueryCtx, row: Doc<'activity'>): Promise<Infer<typeof activityRowValidator>> => ({
  _id: row._id,
  at: row.at,
  actor: row.actor.kind === 'contact' ? { kind: 'contact' as const, name: row.actor.name } : row.actor,
  ...(await effectsView(ctx, row)),
})

/** Activity: every write on the User's things in an Org, newest first. */
export const listForCurrentUser = query({
  args: { orgId: v.string() },
  returns: v.array(activityRowValidator),
  handler: async (ctx, args) => {
    const user = await findCurrentUser(ctx)
    const orgId = ctx.db.normalizeId('orgs', args.orgId)
    if (!user || !orgId) return []
    const rows = await ctx.db
      .query('activity')
      .withIndex('by_userId_and_orgId_and_at', (q) => q.eq('userId', user._id).eq('orgId', orgId))
      .order('desc')
      .take(ACTIVITY_PAGE)
    const views = []
    for (const row of rows) views.push(await toRowView(ctx, row))
    return views
  },
})

/** Undo from an Activity row: puts back its own effects. Returns false when it was already undone. */
export const undoForCurrentUser = mutation({
  args: { activityId: v.id('activity') },
  returns: v.boolean(),
  handler: async (ctx, { activityId }) => {
    const user = await resolveUser(ctx)
    const row = await ctx.db.get(activityId)
    if (!row || row.userId !== user._id) throw new ConvexError('activity_not_found')
    if (row.undoneAt !== undefined) return false
    const kept = await runUndo(ctx, user._id, row.effects)
    await ctx.db.patch(row._id, { undoneAt: Date.now(), ...(kept.length > 0 ? { undoKept: kept } : {}) })
    return true
  },
})

/** Keeps the name an MCP client gave on `initialize`, so its writes show by name. */
export const rememberMcpAgent = internalMutation({
  args: { userId: v.id('users'), clientId: v.string(), name: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const name = trim(args.name).slice(0, MAX_AGENT_NAME_LENGTH)
    if (name === '') return null
    const known = await ctx.db
      .query('mcpAgents')
      .withIndex('by_userId_and_clientId', (q) => q.eq('userId', args.userId).eq('clientId', args.clientId))
      .unique()
    if (!known) await ctx.db.insert('mcpAgents', { ...args, name })
    else if (known.name !== name) await ctx.db.patch(known._id, { name })
    return null
  },
})

const mcpActor = async (ctx: QueryCtx, userId: Id<'users'>, clientId: string) => {
  const known = await ctx.db
    .query('mcpAgents')
    .withIndex('by_userId_and_clientId', (q) => q.eq('userId', userId).eq('clientId', clientId))
    .unique()
  return { kind: 'mcp' as const, name: known?.name ?? 'An MCP agent' }
}

/**
 * An MCP agent's write, run in one transaction with its Activity row. A write Undo can put back records what it
 * changed; any other write is named by its tool and the Task it touched.
 */
export const runMcpWrite = internalMutation({
  args: {
    userId: v.id('users'),
    teamIds: v.array(v.string()),
    clientId: v.string(),
    toolName: v.string(),
    toolArgs: v.any(),
    /** `ExecuteTaskToolOptions`. */
    options: v.optional(v.any()),
  },
  returns: v.union(
    v.object({ ok: v.literal(true), data: v.optional(v.any()) }),
    v.object({ ok: v.literal(false), message: v.string() }),
  ),
  handler: async (ctx, args) => {
    const toolArgs = (args.toolArgs ?? {}) as Record<string, unknown>
    const actor = await mcpActor(ctx, args.userId, args.clientId)
    const run = async () => {
      const out = await executeTaskTool(
        ctx,
        { userId: args.userId, teamIds: args.teamIds },
        args.toolName,
        toolArgs,
        args.options as ExecuteTaskToolOptions | undefined,
      )
      if (!out.ok) throw new RefusedTool(out.message)
      return out.data
    }
    try {
      if (includes(UNDOABLE_TOOL_NAMES, args.toolName)) {
        const data = await recordWrite(ctx, { userId: args.userId, actor, toolName: args.toolName, toolArgs }, run)
        return { ok: true as const, data }
      }
      const taskIds = isArray(toolArgs.taskIds) ? filter(toolArgs.taskIds, isString) : []
      // Past the limit the executor refuses the write, so there is nothing to snapshot.
      const distinctTasks = uniq(map(compact(map(taskIds, trim)), (id) => occurrenceWriteArgs(id).baseTaskId)).length
      if (includes(BULK_TASK_WRITE_TOOL_NAMES, args.toolName) && distinctTasks <= BULK_TASK_WRITE_LIMIT) {
        const data = await recordTaskWrites(ctx, { userId: args.userId, actor, taskIds }, run)
        return { ok: true as const, data }
      }
      const taskId = typeof toolArgs.taskId === 'string' ? trim(toolArgs.taskId) : ''
      const task = taskId !== '' ? await findTask(ctx, taskId) : null
      const data = await run()
      if (task) {
        await recordActivity(ctx, {
          userId: args.userId,
          actor,
          effects: [{ kind: 'other', summary: `${toolLabel(args.toolName)} '${task.title}'` }],
        })
      }
      return { ok: true as const, data }
    } catch (error) {
      // A refused tool wrote nothing: its own mutation rolled back, and no row was recorded.
      if (error instanceof RefusedTool) return { ok: false as const, message: error.message }
      throw error
    }
  },
})

class RefusedTool extends Error {}

/** Writes an Activity row's Undo can put back: they record what they changed. */
const UNDOABLE_TOOL_NAMES = [
  'create_task',
  'update_task',
  'complete_task',
  'uncomplete_task',
  'delete_task',
  'unarchive_task',
  'pause_series',
  'reenable_series',
  'toggle_my_done',
  'create_tag',
  'update_tag',
  'archive_tag',
  'create_team',
  'update_team',
  'archive_team',
  'unarchive_team',
]

/** `share_task` → "Share task". */
const toolLabel = (toolName: string) => {
  const words = toolName.replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}
