import { flatMap, map } from 'lodash'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { loadPlacedMembershipTasksForTeams, unionTasksById } from './taskShareAuthz'

/** A due range a load keeps List rows from; either end may be open. A Task with no due time is never inside. */
export type DueRange = { after?: number; before?: number }

/** Which List rows a load reads. Placed membership is still unioned unfiltered. */
export type TaskLoadNarrowing = {
  /** Team-task fetch uses `by_teamId_status`. */
  status?: string
  /** Without a status, team-task fetch reads only Tasks due inside it (`by_teamId_and_dueTime`). */
  dueRange?: DueRange
}

/**
 * Org-visible Task load: Tasks this viewer can see on the given Lists —
 * team Tasks union placed-membership Tasks. Planning list, Catch Up load,
 * and Habits overview fetch through this module. Callers keep their own
 * recipes (filter/window/expand, excluded Lists/attention, lifecycle projection).
 */
export type LoadOrgVisibleTasksParams = TaskLoadNarrowing & {
  userId: string
  teamIds: string[]
}

export type OrgVisibleTaskLoad = {
  tasks: Doc<'tasks'>[]
  placedMembershipTaskIds: Set<string>
}

const emptyOrgVisibleTaskLoad = (): OrgVisibleTaskLoad => ({
  tasks: [],
  placedMembershipTaskIds: new Set(),
})

const loadTeamRows = (
  ctx: QueryCtx,
  teamId: string,
  { status, dueRange }: TaskLoadNarrowing,
): Promise<Doc<'tasks'>[]> => {
  if (status !== undefined) {
    return ctx.db
      .query('tasks')
      .withIndex('by_teamId_status', (q) => q.eq('teamId', teamId).eq('status', status))
      .collect()
  }
  if (dueRange !== undefined) {
    return ctx.db
      .query('tasks')
      .withIndex('by_teamId_and_dueTime', (q) => {
        const from = q.eq('teamId', teamId).gte('dueTime', dueRange.after ?? -Number.MAX_VALUE)
        return dueRange.before === undefined ? from : from.lt('dueTime', dueRange.before)
      })
      .collect()
  }
  return ctx.db
    .query('tasks')
    .withIndex('by_teamId', (q) => q.eq('teamId', teamId))
    .collect()
}

/** The given Lists' own Tasks, List by List, narrowed by `status` or else `dueRange`. */
export const loadTeamTasks = async (
  ctx: QueryCtx,
  teamIds: string[],
  narrowing: TaskLoadNarrowing = {},
): Promise<Doc<'tasks'>[]> => flatMap(await Promise.all(map(teamIds, (teamId) => loadTeamRows(ctx, teamId, narrowing))))

export const loadOrgVisibleTasks = async (
  ctx: QueryCtx,
  params: LoadOrgVisibleTasksParams,
): Promise<OrgVisibleTaskLoad> => {
  if (params.teamIds.length === 0) return emptyOrgVisibleTaskLoad()

  const [teamTasks, membershipTasks] = await Promise.all([
    loadTeamTasks(ctx, params.teamIds, params),
    loadPlacedMembershipTasksForTeams(ctx, params.userId, params.teamIds),
  ])

  return {
    tasks: unionTasksById(teamTasks, membershipTasks),
    placedMembershipTaskIds: new Set(map(membershipTasks, (task) => task._id as string)),
  }
}
