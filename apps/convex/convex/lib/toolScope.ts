import { ConvexError, v, type Infer } from 'convex/values'
import { find, get, includes } from 'lodash'
import { occurrenceWriteArgs } from '@karine/types/series'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { getDocById } from './getDocById'
import { loadSeries } from './seriesHead'
import { collectDescendantTaskIds } from './taskShare'

/**
 * The Lists an MCP caller may reach: every List the User belongs to (`teamIds`), narrowed to one
 * (`scopedTeamId`) when the call is scoped to one List. A `*ForUser` write that takes it checks its target
 * in the same transaction as the write; a write without it (web, notification tokens) keeps its own authz.
 */
export const toolScopeValidator = v.object({
  teamIds: v.array(v.string()),
  scopedTeamId: v.optional(v.string()),
})

export type ToolScope = Infer<typeof toolScopeValidator>

const TOOL_SCOPE_REFUSAL = 'toolScopeRefusal'

/** Thrown from a write's mutation, which rolls back whatever it wrote; the tool caller answers with its message. */
export const toolScopeRefusal = (message: string) => new ConvexError({ kind: TOOL_SCOPE_REFUSAL, message })

/** The refusal message when `error` is a scope refusal, also after it crossed `runMutation`; else undefined. */
export const toolScopeRefusalMessage = (error: unknown): string | undefined =>
  get(error, ['data', 'kind']) === TOOL_SCOPE_REFUSAL ? (get(error, ['data', 'message']) as string) : undefined

/** Why a requested List (create into, move to, place on, rename…) is out of scope; undefined when it is in. */
export const teamScopeRefusal = (scope: ToolScope, teamId: string): string | undefined => {
  if (!includes(scope.teamIds, teamId)) return 'Access denied for this team'
  if (scope.scopedTeamId !== undefined && teamId !== scope.scopedTeamId) return 'Access denied for this team'
  return undefined
}

/** Why a Task on `taskTeamId` is out of scope; undefined when it is in. */
export const taskScopeRefusal = (scope: ToolScope, taskTeamId: string): string | undefined => {
  if (!includes(scope.teamIds, taskTeamId)) return 'Access denied'
  if (scope.scopedTeamId !== undefined && taskTeamId !== scope.scopedTeamId) return 'Access denied for this team'
  return undefined
}

const findOrNull = async <T extends 'tasks' | 'tags'>(ctx: Pick<QueryCtx, 'db'>, table: T, id: string) => {
  try {
    return await getDocById(ctx, table, id)
  } catch {
    return null
  }
}

export const assertTeamInScope = (scope: ToolScope | undefined, teamId: string): void => {
  if (scope === undefined) return
  const refusal = teamScopeRefusal(scope, teamId)
  if (refusal !== undefined) throw toolScopeRefusal(refusal)
}

/**
 * The rows a scoped write on `task` must find in scope. A Task outside a Series is just itself. A Series write may
 * touch any member (delete, archive, unarchive, pause and re-enable rewrite them all; a Slot write patches the live
 * head and exception dates on the others), and a peeled Series can keep members on several Lists, so the rule is:
 * every member of the Series (root, head, peeled and materialized rows) must be in scope. `loadSeries` already
 * reads the members the write reads, so this adds no new read to the transaction.
 */
const taskWriteRows = async (ctx: QueryCtx, task: Doc<'tasks'>): Promise<Doc<'tasks'>[]> => {
  const series = await loadSeries(ctx, String(task._id), task)
  return series === null ? [task] : [task, ...series.members]
}

/**
 * Checks every row the write may touch is in scope: the Task, or every member of its Series. The id may be a slot
 * id (`base::slot`). No-op without a scope.
 */
export const assertTaskInScope = async (ctx: QueryCtx, scope: ToolScope | undefined, taskId: string): Promise<void> => {
  if (scope === undefined) return
  const { baseTaskId } = occurrenceWriteArgs(taskId)
  const task = await findOrNull(ctx, 'tasks', baseTaskId)
  if (task === null) throw toolScopeRefusal('Task not found')
  const rows = await taskWriteRows(ctx, task)
  const refusal = find(
    rows.map((row) => taskScopeRefusal(scope, row.teamId)),
    (message) => message !== undefined,
  )
  if (refusal !== undefined) throw toolScopeRefusal(refusal)
}

/** Checks the Tag's List is in scope; no-op without a scope. */
export const assertTagInScope = async (
  ctx: Pick<QueryCtx, 'db'>,
  scope: ToolScope | undefined,
  tagId: string,
): Promise<void> => {
  if (scope === undefined) return
  const tag = await findOrNull(ctx, 'tags', tagId)
  if (tag === null) throw toolScopeRefusal('Tag not found')
  assertTeamInScope(scope, tag.teamId)
}

/**
 * Checks every Task a share or unshare writes a membership on is in scope: the named Task and each descendant the
 * share handler walks (`collectDescendantTaskIds`), since a subtask moved to another List is no Series member and
 * `assertTaskInScope` never sees it. No-op without a scope.
 */
export const assertTaskSubtreeInScope = async (
  ctx: QueryCtx,
  scope: ToolScope | undefined,
  taskId: string,
): Promise<void> => {
  if (scope === undefined) return
  await assertTaskInScope(ctx, scope, taskId)
  const subtreeTaskIds = await collectDescendantTaskIds(ctx, occurrenceWriteArgs(taskId).baseTaskId as Id<'tasks'>)
  for (const subtreeTaskId of subtreeTaskIds) {
    const row = await ctx.db.get(subtreeTaskId)
    if (row === null) continue
    const refusal = taskScopeRefusal(scope, row.teamId)
    if (refusal !== undefined) throw toolScopeRefusal(refusal)
  }
}
