import { v } from 'convex/values'

export const taskWriteOriginValidator = v.optional(
  v.union(v.literal('google_sync'), v.literal('mcp'), v.literal('unknown')),
)

/** Args of `internal.tasks.createForUser`, shared so the task tools can check a model's create before sending it. */
export const createForUserArgs = {
  userId: v.id('users'),
  title: v.string(),
  description: v.optional(v.string()),
  teamId: v.string(),
  tagIds: v.optional(v.array(v.string())),
  priority: v.optional(v.string()),
  dueTime: v.optional(v.number()),
  timezone: v.optional(v.string()),
  recurrence: v.optional(
    v.object({
      rrule: v.string(),
      timezone: v.string(),
      isActive: v.boolean(),
    }),
  ),
  imageStorageId: v.optional(v.id('_storage')),
  attachmentStorageIds: v.optional(v.array(v.id('_storage'))),
  createId: v.optional(v.string()),
  taskWriteOrigin: taskWriteOriginValidator,
}

/** Args of `internal.tasks.updateForUser`, shared so the task tools can check a model's update before sending it. */
export const updateForUserArgs = {
  userId: v.id('users'),
  taskId: v.string(),
  occurrenceDueTime: v.optional(v.number()),
  updateAllNext: v.optional(v.boolean()),
  title: v.optional(v.string()),
  description: v.optional(v.string()),
  status: v.optional(v.string()),
  priority: v.optional(v.string()),
  teamId: v.optional(v.string()),
  tagIds: v.optional(v.array(v.string())),
  addTagIds: v.optional(v.array(v.string())),
  removeTagIds: v.optional(v.array(v.string())),
  dueTime: v.optional(v.union(v.number(), v.null())),
  endTime: v.optional(v.union(v.number(), v.null())),
  completedAt: v.optional(v.union(v.number(), v.null())),
  // Deprecated (ADR-0016): accepted from older clients but never persisted. Remove with the schema narrow.
  isTemplate: v.optional(v.boolean()),
  recurrence: v.optional(
    v.union(
      v.object({
        rrule: v.string(),
        exceptionOccurrences: v.optional(v.array(v.number())),
        // Deprecated (ADR-0016): promoted to exceptionOccurrences on write. Remove with the schema narrow.
        exceptionDates: v.optional(v.array(v.number())),
        timezone: v.string(),
        endAt: v.optional(v.number()),
        isActive: v.boolean(),
        previousTaskId: v.optional(v.string()),
        rootTaskId: v.optional(v.string()),
      }),
      v.null(),
    ),
  ),
  imageStorageId: v.optional(v.union(v.id('_storage'), v.null())),
  taskWriteOrigin: taskWriteOriginValidator,
}
