import { v } from 'convex/values'

export const habitPhaseValidator = v.union(v.literal('active'), v.literal('ended'), v.literal('archived'))

// `taskId` is the Habit link's Task (the Series identity on a Series). `completeId` is the Task row that the
// Complete stamped, and the check's `at` is that row's `completedAt`.
export const habitCheckSourceValidator = v.union(
  v.object({ kind: v.literal('done') }),
  v.object({ kind: v.literal('addToPeriod') }),
  v.object({ kind: v.literal('taskComplete'), taskId: v.id('tasks'), completeId: v.id('tasks') }),
)
