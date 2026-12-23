import { groupBy, some } from 'lodash'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { getDocById } from './getDocById'

export const groupTasksBySeriesRoot = <T extends { _id: string; recurrence?: { rootTaskId?: string } | null }>(
  tasks: T[],
): Record<string, T[]> => groupBy(tasks, (task) => task.recurrence?.rootTaskId ?? task._id)

export const getSeriesTasks = async (ctx: QueryCtx | MutationCtx, rootTaskId: string) => {
  const members = await ctx.db
    .query('tasks')
    .withIndex('by_recurrence_rootTaskId', (q: any) => q.eq('recurrence.rootTaskId', rootTaskId))
    .collect()
  const root = await getDocById(ctx, 'tasks', rootTaskId)
  if (root && !some(members, (member) => member._id === rootTaskId)) {
    members.push(root)
  }
  return members
}
