/**
 * The MCP server's tools (Convex ADR-0007): their JSON schemas, which `tools/list` serves and `parseTaskToolArgs`
 * checks `tools/call` args against.
 */
import { closedValues, Priority, TaskStatus } from '@karine/types'
import {
  CATCH_UP_DECISION,
  MISSED_HABIT_TARGET_DECISION,
  REVIEW_DECISION,
  REVIEW_KIND,
  STALE_LIST_DECISION,
} from '@karine/types/catch-up'
import { concat, filter, find, fromPairs, keys, map, toPairs, uniq, without } from 'lodash'
import { z, type ZodTypeAny } from 'zod'

type JsonSchemaProperty = {
  type: string
  enum?: readonly string[]
  items?: JsonSchemaProperty
  properties?: Record<string, JsonSchemaProperty>
  required?: string[]
}

type JsonSchemaObject = {
  type: 'object'
  properties: Record<string, JsonSchemaProperty>
  required?: string[]
}

type TaskToolCatalogEntry = {
  name: string
  description: string
  properties: Record<string, JsonSchemaProperty>
  required: string[]
  /** When true, MCP `tools/call` dispatches through `executeTaskTool`. */
  execute?: boolean
}

const TASK_PRIORITY_VALUES = closedValues(Priority) as readonly string[]
const TASK_STATUS_VALUES = without(closedValues(TaskStatus), TaskStatus.deleted) as readonly string[]
const CATCH_UP_DECISION_VALUES = closedValues(CATCH_UP_DECISION) as readonly string[]
const REVIEW_KIND_VALUES = closedValues(REVIEW_KIND) as readonly string[]
const REVIEW_DECISION_VALUES = closedValues(REVIEW_DECISION) as readonly string[]
/**
 * What apply_review_decision takes: the Review Decisions on a Task card plus a Stale List card's
 * and a Missed Habit targets card's own.
 */
const REVIEW_CARD_DECISION_VALUES = uniq([
  ...REVIEW_DECISION_VALUES,
  ...(closedValues(STALE_LIST_DECISION) as readonly string[]),
  ...(closedValues(MISSED_HABIT_TARGET_DECISION) as readonly string[]),
]) as readonly string[]

const JSON_SCHEMA = {
  string: { type: 'string' } as const,
  number: { type: 'number' } as const,
  boolean: { type: 'boolean' } as const,
  stringArray: { type: 'array', items: { type: 'string' } } as const,
  numberArray: { type: 'array', items: { type: 'number' } } as const,
  taskPriority: { type: 'string', enum: TASK_PRIORITY_VALUES } as const,
  taskStatus: { type: 'string', enum: TASK_STATUS_VALUES } as const,
  catchUpDecision: { type: 'string', enum: CATCH_UP_DECISION_VALUES } as const,
  reviewKind: { type: 'string', enum: REVIEW_KIND_VALUES } as const,
  reviewDecision: { type: 'string', enum: REVIEW_DECISION_VALUES } as const,
  reviewCardDecision: { type: 'string', enum: REVIEW_CARD_DECISION_VALUES } as const,
  teamId: { type: 'string' } as const,
  // A new Recurrence starts active: Pause has its own tool.
  recurrenceAttach: {
    type: 'object',
    properties: {
      rrule: { type: 'string' },
      timezone: { type: 'string' },
    },
    required: ['rrule', 'timezone'],
  },
  recurrenceUpdate: {
    type: 'object',
    properties: {
      rrule: { type: 'string' },
      timezone: { type: 'string' },
      isActive: { type: 'boolean' },
      exceptionOccurrences: { type: 'array', items: { type: 'number' } },
      exceptionDates: { type: 'array', items: { type: 'number' } },
      endAt: { type: 'number' },
      previousTaskId: { type: 'string' },
      rootTaskId: { type: 'string' },
    },
    required: ['rrule', 'timezone', 'isActive'],
  },
} satisfies Record<string, JsonSchemaProperty>

const TASK_TOOLS: TaskToolCatalogEntry[] = [
  {
    name: 'list_tasks',
    description:
      'List tasks for a team the API key can access. Optionally filter by status, priority, tags, start dates, or title. afterDueDate and beforeDueDate filter on the task start (dueTime, unix ms).',
    properties: {
      teamId: JSON_SCHEMA.teamId,
      status: JSON_SCHEMA.taskStatus,
      priority: JSON_SCHEMA.taskPriority,
      tagIds: JSON_SCHEMA.stringArray,
      afterDueDate: JSON_SCHEMA.number,
      beforeDueDate: JSON_SCHEMA.number,
      title: JSON_SCHEMA.string,
    },
    required: ['teamId'],
    execute: true,
  },
  {
    name: 'get_task',
    description: 'Get a single task by id (must belong to an authorized team).',
    properties: { taskId: JSON_SCHEMA.string },
    required: ['taskId'],
    execute: true,
  },
  {
    name: 'create_task',
    description:
      'Create a task owned by the API key user. Resolvable #tag tokens in title are stripped and attached like in-app create. dueTime is when the task starts (unix ms), not a deadline. Optional timezone is the caller IANA zone for Capture NLP start/recurrence on create.',
    properties: {
      title: JSON_SCHEMA.string,
      teamId: JSON_SCHEMA.teamId,
      description: JSON_SCHEMA.string,
      priority: JSON_SCHEMA.taskPriority,
      tagIds: JSON_SCHEMA.stringArray,
      dueTime: JSON_SCHEMA.number,
      timezone: JSON_SCHEMA.string,
      recurrence: JSON_SCHEMA.recurrenceAttach,
      attachmentStorageIds: JSON_SCHEMA.stringArray,
    },
    required: ['title', 'teamId'],
    execute: true,
  },
  {
    name: 'update_task',
    description:
      'Patch fields on a task. When title is set, resolvable #tag tokens are stripped and merged into tagIds like in-app update. dueTime is when the task starts and endTime when it ends (unix ms); neither is a deadline.',
    properties: {
      taskId: JSON_SCHEMA.string,
      title: JSON_SCHEMA.string,
      description: JSON_SCHEMA.string,
      priority: JSON_SCHEMA.taskPriority,
      status: JSON_SCHEMA.taskStatus,
      tagIds: JSON_SCHEMA.stringArray,
      dueTime: JSON_SCHEMA.number,
      endTime: JSON_SCHEMA.number,
      recurrence: JSON_SCHEMA.recurrenceUpdate,
      updateAllNext: JSON_SCHEMA.boolean,
    },
    required: ['taskId'],
    execute: true,
  },
  {
    name: 'complete_task',
    description: 'Mark a task as completed.',
    properties: { taskId: JSON_SCHEMA.string },
    required: ['taskId'],
    execute: true,
  },
  {
    name: 'delete_task',
    description: 'Archive a task (soft delete).',
    properties: { taskId: JSON_SCHEMA.string },
    required: ['taskId'],
    execute: true,
  },
  {
    name: 'uncomplete_task',
    description: 'Reopen a completed task (uncomplete).',
    properties: { taskId: JSON_SCHEMA.string },
    required: ['taskId'],
    execute: true,
  },
  {
    name: 'skip_occurrence',
    description: 'Skip one occurrence of a recurring task.',
    properties: { taskId: JSON_SCHEMA.string },
    required: ['taskId'],
    execute: true,
  },
  {
    name: 'unarchive_task',
    description: 'Unarchive a previously archived task.',
    properties: { taskId: JSON_SCHEMA.string },
    required: ['taskId'],
    execute: true,
  },
  {
    name: 'hard_delete_task',
    description: 'Permanently delete a task. Use delete_task to archive instead.',
    properties: { taskId: JSON_SCHEMA.string },
    required: ['taskId'],
    execute: true,
  },
  {
    name: 'pause_series',
    description: 'Pause a Series (stop Recurrence without ending it). Do not use update_task to turn Recurrence off.',
    properties: { taskId: JSON_SCHEMA.string },
    required: ['taskId'],
    execute: true,
  },
  {
    name: 'reenable_series',
    description: 'Re-enable a paused Series.',
    properties: { taskId: JSON_SCHEMA.string },
    required: ['taskId'],
    execute: true,
  },
  {
    name: 'apply_catch_up_decision',
    description: 'Apply a Catch Up Decision (do, delay, done, or archive) for a task in an org.',
    properties: {
      orgId: JSON_SCHEMA.string,
      decision: JSON_SCHEMA.catchUpDecision,
      taskId: JSON_SCHEMA.string,
      timezone: JSON_SCHEMA.string,
    },
    required: ['orgId', 'decision', 'taskId', 'timezone'],
    execute: true,
  },
  {
    name: 'list_review_cards',
    description:
      'List the Task cards of a Review kind for the user in an org: startTheDay (Late and starting today) or closeOut ' +
      '(open Tasks starting today plus Late Tasks not decided on today). Each card has taskId, title, listName, bucket ' +
      '(late or startingToday), local start, isOwner, isSeries, and decisions: the Review Decisions that card allows. ' +
      'Pass taskId and one of those decisions to apply_review_decision. weeklyReview returns sections in order ' +
      '(noDate, then staleLists, then missedHabitTargets, then pausedSeries), each with label, total and cards. A noDate ' +
      'or pausedSeries card has taskId, title, listName, isOwner and decisions; a staleLists card is a List gone quiet ' +
      'for over 14 days, with listId, title, isOwner, lastActivityAt, daysSinceActivity and decisions. ' +
      'A missedHabitTargets card is a Habit that fell short of its target in its last finished calendar period: ' +
      'habitId, title, count, target, periodStart, periodEnd and decisions (keep, lowerTarget, end). ' +
      'A noDate card takes its decision through apply_review_decision with kind weeklyReview and taskId; a staleLists ' +
      'card through apply_review_decision with kind weeklyReview and listId; a missedHabitTargets card through ' +
      'apply_review_decision with kind weeklyReview and habitId. A pausedSeries card ' +
      'resumes through reenable_series, archives through delete_task, and keep needs no write. ' +
      'Pass taskIds to list only those cards (a Review handed off with "Let Karine finish"); for weeklyReview a ' +
      'Paused Series card is matched by its taskId, a Stale List card by its listId and a Missed Habit targets card ' +
      'by its habitId. An id that is no longer a card is left out.',
    properties: {
      orgId: JSON_SCHEMA.string,
      kind: JSON_SCHEMA.reviewKind,
      timezone: JSON_SCHEMA.string,
      taskIds: JSON_SCHEMA.stringArray,
    },
    required: ['orgId', 'kind', 'timezone'],
    execute: true,
  },
  {
    name: 'apply_review_decision',
    description:
      'Apply a Review Decision to a Task card in a Review kind (startTheDay, closeOut, weeklyReview). ' +
      'startTheDay offers only today, delay, done and archive; clearDate is weeklyReview only. ' +
      "Take only a decision the card's list_review_cards decisions name. tomorrow keeps a time-specific start clock. " +
      'pickDate needs date as YYYY-MM-DD. keep drops the card for this Review without changing the Task. ' +
      'A Series card refuses date moves; in closeOut it takes only done or skip (its current open slot). ' +
      'Only the Owner may move dates, skip, or archive; anyone else may keep, done (my-Done), or delay. ' +
      'A Weekly review Stale List card passes listId instead of taskId and takes open, archive, markCollection or keep: ' +
      'archive archives the List and markCollection makes it a Collection (it never shows in a Review again), both ' +
      'List owner only; open and keep write nothing (open: tell the user which List to open). ' +
      'A Task card needs taskId. A Missed Habit targets card (weeklyReview only) passes habitId instead, with ' +
      'keep (no write), lowerTarget (needs target, a whole number below the current target), or end (Pause the Habit).',
    properties: {
      orgId: JSON_SCHEMA.string,
      kind: JSON_SCHEMA.reviewKind,
      decision: JSON_SCHEMA.reviewCardDecision,
      taskId: JSON_SCHEMA.string,
      listId: JSON_SCHEMA.string,
      habitId: JSON_SCHEMA.string,
      target: JSON_SCHEMA.number,
      timezone: JSON_SCHEMA.string,
      date: JSON_SCHEMA.string,
    },
    required: ['orgId', 'kind', 'decision', 'timezone'],
    execute: true,
  },
  {
    name: 'list_habits',
    description:
      "List the user's Habits in an org. Each has habitId, title, rrule (the calendar period, FREQ=DAILY|WEEKLY|" +
      'MONTHLY|YEARLY;INTERVAL=n), target (checks per period), count (checks so far this period), phase (active, ended ' +
      'or archived), timezone, periodStartMs and periodEndMs. Use it to find the habitId for edit_habit.',
    properties: { orgId: JSON_SCHEMA.string },
    required: ['orgId'],
    execute: true,
  },
  {
    name: 'edit_habit',
    description:
      'Edit one Habit: its title, its target (a whole number of checks per period, at least 1) and/or its period ' +
      '(daily, weekly, monthly or yearly, every interval periods; a period without interval means every 1). Pass only ' +
      'what changes. Find habitId with list_habits, preferring an active Habit when titles repeat. ' +
      'Use when the user asks to rename a habit or change how often it counts (e.g. "take a pill once a day, not 3 times").',
    properties: {
      habitId: JSON_SCHEMA.string,
      title: JSON_SCHEMA.string,
      target: JSON_SCHEMA.number,
      period: { type: 'string', enum: ['daily', 'weekly', 'monthly', 'yearly'] },
      interval: JSON_SCHEMA.number,
    },
    required: ['habitId'],
    execute: true,
  },
  {
    name: 'list_tags',
    description: 'List tags for a team.',
    properties: { teamId: JSON_SCHEMA.teamId },
    required: ['teamId'],
    execute: true,
  },
  {
    name: 'create_tag',
    description: 'Create a tag on a team.',
    properties: {
      title: JSON_SCHEMA.string,
      teamId: JSON_SCHEMA.teamId,
      color: JSON_SCHEMA.string,
    },
    required: ['title', 'teamId'],
    execute: true,
  },
  {
    name: 'share_task',
    description: 'Share a task with an accepted contact.',
    properties: {
      taskId: JSON_SCHEMA.string,
      contactId: JSON_SCHEMA.string,
    },
    required: ['taskId', 'contactId'],
    execute: true,
  },
  {
    name: 'unshare_task',
    description: 'Remove a contact share from a task.',
    properties: {
      taskId: JSON_SCHEMA.string,
      contactId: JSON_SCHEMA.string,
    },
    required: ['taskId', 'contactId'],
    execute: true,
  },
  {
    name: 'place_task',
    description: 'Place a shared-task membership onto a List the user can access.',
    properties: {
      taskId: JSON_SCHEMA.string,
      teamId: JSON_SCHEMA.teamId,
    },
    required: ['taskId', 'teamId'],
    execute: true,
  },
  {
    name: 'toggle_my_done',
    description: 'Toggle My Done on a shared-task membership.',
    properties: {
      taskId: JSON_SCHEMA.string,
      myDone: JSON_SCHEMA.boolean,
    },
    required: ['taskId', 'myDone'],
    execute: true,
  },
  {
    name: 'add_task_attachments',
    description: 'Attach uploaded files to a task by storage id.',
    properties: {
      taskId: JSON_SCHEMA.string,
      storageIds: JSON_SCHEMA.stringArray,
    },
    required: ['taskId', 'storageIds'],
    execute: true,
  },
  {
    name: 'remove_task_attachment',
    description: 'Remove one attachment from a task.',
    properties: {
      taskId: JSON_SCHEMA.string,
      attachmentId: JSON_SCHEMA.string,
    },
    required: ['taskId', 'attachmentId'],
    execute: true,
  },
  {
    name: 'update_tag',
    description: 'Update a tag.',
    properties: {
      tagId: JSON_SCHEMA.string,
      title: JSON_SCHEMA.string,
      color: JSON_SCHEMA.string,
      status: JSON_SCHEMA.string,
    },
    required: ['tagId'],
    execute: true,
  },
  {
    name: 'archive_tag',
    description: 'Archive a tag.',
    properties: { tagId: JSON_SCHEMA.string },
    required: ['tagId'],
    execute: true,
  },
  {
    name: 'delete_tag',
    description: 'Delete a tag (soft delete).',
    properties: { tagId: JSON_SCHEMA.string },
    required: ['tagId'],
    execute: true,
  },
  {
    name: 'list_teams',
    description:
      'List active Lists (teams) the user can access. Each List carries its _id and orgId, which the other tools take as teamId and orgId.',
    properties: {},
    required: [],
    execute: true,
  },
  {
    name: 'create_team',
    description:
      'Create a new empty List (team) in the org (orgId, from any List list_teams returns). Reuses an existing active List when the name matches case-insensitively unless the user asks for another. Returns the List, whose _id the other tools take as teamId.',
    properties: { name: JSON_SCHEMA.string, orgId: JSON_SCHEMA.string },
    required: ['name', 'orgId'],
    execute: true,
  },
  {
    name: 'update_team',
    description: 'Rename a List (team).',
    properties: {
      teamId: JSON_SCHEMA.teamId,
      name: JSON_SCHEMA.string,
    },
    required: ['teamId', 'name'],
    execute: true,
  },
  {
    name: 'archive_team',
    description: 'Archive a List (team). Inbox cannot be archived.',
    properties: { teamId: JSON_SCHEMA.teamId },
    required: ['teamId'],
    execute: true,
  },
  {
    name: 'unarchive_team',
    description: 'Unarchive a List (team).',
    properties: { teamId: JSON_SCHEMA.teamId },
    required: ['teamId'],
    execute: true,
  },
  {
    name: 'delete_team',
    description: 'Permanently delete a List (team). Inbox cannot be deleted.',
    properties: { teamId: JSON_SCHEMA.teamId },
    required: ['teamId'],
    execute: true,
  },
]

/** The most Tasks one bulk write takes, so it stays one transaction well inside Convex's limits. */
export const BULK_TASK_WRITE_LIMIT = 100

/** The MCP writes on several Tasks at once: Activity records each Task's change as `update_task` does. */
export const BULK_TASK_WRITE_TOOL_NAMES = ['move_tasks', 'update_tasks'] as const

const BULK_TASK_TOOLS: TaskToolCatalogEntry[] = [
  {
    name: 'move_tasks',
    description: `Move one or more Tasks (up to ${BULK_TASK_WRITE_LIMIT}) to another List the user can access, by taskIds and the List's teamId (from list_teams or create_team). A Series moves as update_task with a teamId moves it. All or nothing: when one Task can't move, none does.`,
    properties: { taskIds: JSON_SCHEMA.stringArray, teamId: JSON_SCHEMA.teamId },
    required: ['taskIds', 'teamId'],
    execute: true,
  },
  {
    name: 'update_tasks',
    description: `Change several Tasks (up to ${BULK_TASK_WRITE_LIMIT}) in one call: add Tags (addTagIds), remove Tags (removeTagIds), and/or move them to a List (teamId). Tags a Task already has stay. Find Tag ids with list_tags and Task ids with list_tasks. All or nothing: when one Task can't change, none does.`,
    properties: {
      taskIds: JSON_SCHEMA.stringArray,
      addTagIds: JSON_SCHEMA.stringArray,
      removeTagIds: JSON_SCHEMA.stringArray,
      teamId: JSON_SCHEMA.teamId,
    },
    required: ['taskIds'],
    execute: true,
  },
]

const DASHBOARD_TOOLS: TaskToolCatalogEntry[] = [
  {
    name: 'list_dashboards',
    description:
      'List dashboards for a user in an org, limited to dashboards that include at least one authorized team.',
    properties: { orgId: JSON_SCHEMA.string },
    required: ['orgId'],
  },
  {
    name: 'get_dashboard',
    description: 'Get a dashboard by id (must belong to the API key user).',
    properties: { dashboardId: JSON_SCHEMA.string },
    required: ['dashboardId'],
  },
  {
    name: 'create_dashboard',
    description: 'Create a dashboard.',
    properties: {
      name: JSON_SCHEMA.string,
      orgId: JSON_SCHEMA.string,
      teamIds: JSON_SCHEMA.stringArray,
    },
    required: ['name', 'orgId', 'teamIds'],
  },
  {
    name: 'update_dashboard',
    description: 'Update a dashboard.',
    properties: {
      dashboardId: JSON_SCHEMA.string,
      name: JSON_SCHEMA.string,
      teamIds: JSON_SCHEMA.stringArray,
    },
    required: ['dashboardId'],
  },
  {
    name: 'delete_dashboard',
    description: 'Deactivate a dashboard.',
    properties: { dashboardId: JSON_SCHEMA.string },
    required: ['dashboardId'],
  },
]

/** Every tool the MCP server lists. Task tools run through `executeTaskTool`; Dashboard tools have their own handlers. */
export const TASK_TOOL_CATALOG: TaskToolCatalogEntry[] = concat(TASK_TOOLS, BULK_TASK_TOOLS, DASHBOARD_TOOLS)

export const MCP_EXECUTE_TASK_TOOL_NAMES = new Set(
  map(
    filter(TASK_TOOL_CATALOG, (entry) => entry.execute === true),
    'name',
  ),
)

type McpToolDefinition = {
  name: string
  description: string
  inputSchema: JsonSchemaObject
}

export const buildMcpToolDefinitions = (): McpToolDefinition[] =>
  map(TASK_TOOL_CATALOG, (entry) => ({
    name: entry.name,
    description: entry.description,
    inputSchema: {
      type: 'object',
      properties: entry.properties,
      ...(entry.required.length > 0 ? { required: entry.required } : {}),
    },
  }))

export const getCatalogEntry = (name: string): TaskToolCatalogEntry | undefined =>
  find(TASK_TOOL_CATALOG, (entry) => entry.name === name)

/** `loose` keeps object keys the schema doesn't name, for parsing args a caller sent rather than describing them. */
export const jsonSchemaPropertyToZod = (property: JsonSchemaProperty, options?: { loose?: boolean }): ZodTypeAny => {
  if (property.type === 'array') {
    if (property.items?.type === 'object') {
      return z.array(jsonSchemaPropertyToZod(property.items, options))
    }
    if (property.items?.type === 'number') {
      return z.array(z.number())
    }
    return z.array(z.string())
  }
  if (property.type === 'object' && property.properties !== undefined) {
    const required = new Set(property.required ?? keys(property.properties))
    const shape = fromPairs(
      map(toPairs(property.properties), ([key, nested]) => {
        const nestedSchema = jsonSchemaPropertyToZod(nested, options)
        return [key, required.has(key) ? nestedSchema : nestedSchema.optional()]
      }),
    )
    return options?.loose === true ? z.looseObject(shape) : z.object(shape)
  }
  if (property.enum !== undefined) {
    return z.enum(property.enum as [string, ...string[]])
  }
  if (property.type === 'number') {
    return z.number()
  }
  if (property.type === 'boolean') {
    return z.boolean()
  }
  return z.string()
}
