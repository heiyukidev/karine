import { filter, get, includes, isEqual, keys, map, pick, startsWith, trim } from 'lodash'
import {
  RECEIPT_TASK_FIELDS,
  type ReceiptEffect,
  type ReceiptNow,
  type ReceiptTagFields,
  type ReceiptTaskFields,
  type ReceiptTaskNow,
} from '@karine/task-logic/receipt'
import { occurrenceWriteArgs } from '@karine/types/series'

import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { getDocById } from './getDocById'
import { getUserTeamIds } from './auth'
import { getTaskMembershipForUser, userCanReadTask } from './taskShareAuthz'

/** A tool that only reads: it writes nothing, so it gets no Activity row. */
export const isReadTool = (toolName: string): boolean => startsWith(toolName, 'list_') || startsWith(toolName, 'get_')

/** The fields a Receipt keeps of a Task, with an empty one as null. */
const receiptFields = (task: Doc<'tasks'>): ReceiptTaskFields => {
  const fields: ReceiptTaskFields = {}
  for (const field of RECEIPT_TASK_FIELDS) {
    const value = task[field]
    fields[field] = value === undefined || value === '' || (Array.isArray(value) && value.length === 0) ? null : value
  }
  return fields
}

export const findTask = async (ctx: QueryCtx, taskId: string) =>
  await getDocById(ctx, 'tasks', occurrenceWriteArgs(taskId).baseTaskId)

/** Finds a Receipt's Tasks as its User may see them now: one no longer shared with them is not found. */
export const taskReader = async (ctx: QueryCtx, userId: Id<'users'>) => {
  const teamIds = await getUserTeamIds(ctx, userId)
  return async (taskId: string) => {
    const task = await findTask(ctx, taskId)
    return task && (await userCanReadTask(ctx, userId, task, teamIds)) ? task : null
  }
}
type TaskReader = Awaited<ReturnType<typeof taskReader>>

/** What a write's Receipt entry needs from before it ran: a Task's or tag's fields, a List's name, or ids. */
type WriteSnapshot = {
  task?: ReceiptTaskFields | null
  tag?: ReceiptTagFields | null
  listName?: string | null
  myDone?: boolean
  /** Tags or Lists there before a create, which can return one that exists instead of making it. */
  existingIds?: string[]
}

const tagFields = (tag: Doc<'tags'>): ReceiptTagFields => ({ title: tag.title, color: tag.color, status: tag.status })

const stringArg = (toolArgs: Record<string, unknown>, key: string) =>
  typeof toolArgs[key] === 'string' ? trim(toolArgs[key]) : ''

export const snapshotBeforeWrite = async (
  ctx: QueryCtx,
  write: {
    userId: string
    teamIds: string[]
    toolName: string
    toolArgs: Record<string, unknown>
  },
): Promise<WriteSnapshot> => {
  const { toolName, toolArgs } = write
  switch (toolName) {
    case 'update_task': {
      const task = await findTask(ctx, writtenTaskId(toolArgs))
      return { task: task ? receiptFields(task) : null }
    }
    case 'toggle_my_done': {
      const task = await findTask(ctx, writtenTaskId(toolArgs))
      const membership = task ? await getTaskMembershipForUser(ctx, task._id, write.userId) : null
      return { myDone: membership?.myDoneAt !== undefined }
    }
    case 'update_tag':
    case 'archive_tag': {
      const tag = await getDocById(ctx, 'tags', stringArg(toolArgs, 'tagId'))
      return { tag: tag ? tagFields(tag) : null }
    }
    case 'update_team': {
      const team = await getDocById(ctx, 'teams', stringArg(toolArgs, 'teamId'))
      return { listName: team?.name ?? null }
    }
    case 'create_tag': {
      const tags = await ctx.db
        .query('tags')
        .withIndex('by_teamId', (q) => q.eq('teamId', stringArg(toolArgs, 'teamId')))
        .collect()
      return { existingIds: map(tags, '_id') }
    }
    case 'create_team':
      return { existingIds: write.teamIds }
    default:
      return {}
  }
}

const writtenTaskId = (toolArgs: Record<string, unknown>): string => {
  const raw = toolArgs.taskId
  return typeof raw === 'string' ? trim(raw) : ''
}

const TASK_EFFECT_BY_TOOL = {
  complete_task: 'completed',
  uncomplete_task: 'uncompleted',
  delete_task: 'archived',
  unarchive_task: 'unarchived',
  pause_series: 'seriesPaused',
  reenable_series: 'seriesResumed',
} as const

const LIST_EFFECT_BY_TOOL = { archive_team: 'listArchived', unarchive_team: 'listUnarchived' } as const

const isNewId = (id: unknown, existingIds: string[] = []): id is string =>
  typeof id === 'string' && !includes(existingIds, id)

export const effectOfWrite = async (
  ctx: QueryCtx,
  write: {
    toolName: string
    toolArgs: Record<string, unknown>
    before: WriteSnapshot
    result: unknown
  },
): Promise<ReceiptEffect | null> => {
  const { toolName, toolArgs, before } = write
  switch (toolName) {
    case 'create_task': {
      const createdId = get(write.result, '_id')
      const created = typeof createdId === 'string' ? await findTask(ctx, createdId) : null
      return created ? { kind: 'created', taskId: created._id, title: created.title } : null
    }
    case 'create_tag': {
      const tagId = get(write.result, '_id') ?? get(write.result, 'id')
      const tag = isNewId(tagId, before.existingIds) ? await getDocById(ctx, 'tags', tagId) : null
      return tag ? { kind: 'tagCreated', tagId: tag._id, name: tag.title } : null
    }
    case 'update_tag':
    case 'archive_tag': {
      const tag = await getDocById(ctx, 'tags', stringArg(toolArgs, 'tagId'))
      if (!tag || !before.tag) return null
      const after = tagFields(tag)
      const changed = filter(keys(after) as (keyof ReceiptTagFields)[], (field) => before.tag![field] !== after[field])
      if (changed.length === 0) return null
      return {
        kind: 'tagChanged',
        tagId: tag._id,
        name: tag.title,
        before: pick(before.tag, changed),
        after: pick(after, changed),
      }
    }
    case 'create_team': {
      const teamId = get(write.result, '_id')
      const team = isNewId(teamId, before.existingIds) ? await getDocById(ctx, 'teams', teamId) : null
      return team ? { kind: 'listCreated', teamId: team._id, name: team.name } : null
    }
    case 'update_team': {
      const team = await getDocById(ctx, 'teams', stringArg(toolArgs, 'teamId'))
      if (!team || before.listName == null || before.listName === team.name) return null
      return { kind: 'listRenamed', teamId: team._id, name: team.name, before: before.listName }
    }
    case 'archive_team':
    case 'unarchive_team': {
      const team = await getDocById(ctx, 'teams', stringArg(toolArgs, 'teamId'))
      return team ? { kind: LIST_EFFECT_BY_TOOL[toolName], teamId: team._id, name: team.name } : null
    }
  }
  const taskId = writtenTaskId(toolArgs)
  const task = taskId !== '' ? await findTask(ctx, taskId) : null
  if (!task) return null
  if (toolName === 'update_task') {
    if (!before.task) return null
    const after = receiptFields(task)
    const changed = filter(RECEIPT_TASK_FIELDS, (field) => !isEqual(before.task![field] ?? null, after[field] ?? null))
    if (changed.length === 0) return null
    const team = changed.includes('teamId') ? await getDocById(ctx, 'teams', task.teamId) : null
    return {
      kind: 'updated',
      taskId,
      title: task.title,
      before: pick(before.task, changed),
      after: pick(after, changed),
      ...(team ? { teamName: team.name } : {}),
    }
  }
  if (toolName === 'toggle_my_done') {
    const done = toolArgs.myDone === true
    return before.myDone === done ? null : { kind: 'myDoneToggled', taskId, title: task.title, done }
  }
  if (toolName in TASK_EFFECT_BY_TOOL) {
    return { kind: TASK_EFFECT_BY_TOOL[toolName as keyof typeof TASK_EFFECT_BY_TOOL], taskId, title: task.title }
  }
  return null
}

/** Everything a Receipt touched, as Undo finds it now. */
export const receiptNow = async (
  ctx: QueryCtx,
  effects: readonly ReceiptEffect[],
  readTask: TaskReader,
): Promise<ReceiptNow> => {
  const tasks: Record<string, ReceiptTaskNow> = {}
  const tags: Record<string, ReceiptTagFields | null> = {}
  const lists: Record<string, { name: string; archived: boolean; empty: boolean } | null> = {}
  for (const effect of effects) {
    if ('taskId' in effect && !(effect.taskId in tasks)) {
      const task = await readTask(effect.taskId)
      tasks[effect.taskId] = task ? { status: task.status, fields: receiptFields(task) } : null
    } else if ('tagId' in effect && !(effect.tagId in tags)) {
      const tag = await getDocById(ctx, 'tags', effect.tagId)
      tags[effect.tagId] = tag && tag.status !== 'deleted' ? tagFields(tag) : null
    } else if ('teamId' in effect && !(effect.teamId in lists)) {
      const team = await getDocById(ctx, 'teams', effect.teamId)
      lists[effect.teamId] = team
        ? { name: team.name, archived: !team.isActive, empty: await isEmptyList(ctx, team._id) }
        : null
    }
  }
  return { tasks, tags, lists }
}

const isEmptyList = async (ctx: QueryCtx, teamId: string) => {
  for await (const task of ctx.db.query('tasks').withIndex('by_teamId', (q) => q.eq('teamId', teamId))) {
    if (task.status !== 'deleted') return false
  }
  return true
}
