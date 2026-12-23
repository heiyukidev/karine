import { ConvexError } from 'convex/values'
import { compact, map, trim } from 'lodash'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { generateInviteToken } from './contactTokens'
import { scheduleDomainEvent } from './productAnalytics'
import { assertOwnerCanWriteTask, assertTaskOwner } from './taskShareAuthz'
import { getDocById } from './getDocById'

const siteBaseUrl = (): string => {
  const raw = process.env.SITE_URL ?? 'http://localhost:5173'
  return trim(raw).replace(/\/$/, '')
}

export const buildTaskEditUrl = (orgId: string, taskId: string): string => {
  return `${siteBaseUrl()}/org/${encodeURIComponent(orgId)}/tasks/today/${encodeURIComponent(taskId)}`
}

export const buildPublicTaskUrl = (token: string): string => {
  return `${siteBaseUrl()}/p/${encodeURIComponent(token)}`
}

export const buildPublicListUrl = (token: string): string => {
  return `${siteBaseUrl()}/l/${encodeURIComponent(token)}`
}

export type PublicTaskTagChip = {
  title: string
  color: string
}

export type PublicTaskView = {
  title: string
  description?: string
  tags: PublicTaskTagChip[]
  dueTime?: number
  endTime?: number
}

const mintUniquePublicToken = async (ctx: MutationCtx): Promise<string> => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const token = generateInviteToken()
    const existing = await ctx.db
      .query('tasks')
      .withIndex('by_publicToken', (q) => q.eq('publicToken', token))
      .first()
    if (!existing) return token
  }
  throw new Error('Failed to mint public link token')
}

const findTaskById = async (ctx: QueryCtx | MutationCtx, taskId: string): Promise<Doc<'tasks'> | null> => {
  try {
    return await getDocById(ctx, 'tasks', taskId)
  } catch {
    return null
  }
}

export const resolveTaskTagsForPublicView = async (
  ctx: QueryCtx | MutationCtx,
  tagIds: string[] | undefined,
): Promise<PublicTaskTagChip[]> => {
  const rows = await Promise.all(
    map(tagIds ?? [], async (tagId) => {
      try {
        return await getDocById(ctx, 'tags', tagId)
      } catch {
        return null
      }
    }),
  )

  return compact(map(rows, (tag) => (tag && tag.status === 'active' ? { title: tag.title, color: tag.color } : null)))
}

export const toPublicTaskView = async (ctx: QueryCtx | MutationCtx, task: Doc<'tasks'>): Promise<PublicTaskView> => {
  const tags = await resolveTaskTagsForPublicView(ctx, task.tagIds)
  return {
    title: task.title,
    description: task.description,
    tags,
    dueTime: task.dueTime,
    endTime: task.endTime,
  }
}

export const getPublicTaskByTokenHandler = async (ctx: QueryCtx, token: string): Promise<PublicTaskView | null> => {
  const trimmed = token.trim()
  if (trimmed.length === 0) return null

  const task = await ctx.db
    .query('tasks')
    .withIndex('by_publicToken', (q) => q.eq('publicToken', trimmed))
    .first()

  if (!task || task.isPublic !== true || !task.publicToken || task.status !== 'active') return null

  return await toPublicTaskView(ctx, task)
}

export const setTaskPublicLinkHandler = async (
  ctx: MutationCtx,
  args: { taskId: string; isPublic: boolean },
  user: Doc<'users'>,
): Promise<{ isPublic: boolean; publicUrl: string | null }> => {
  const task = await findTaskById(ctx, args.taskId)
  if (!task) throw new ConvexError('That task is no longer here.')
  assertTaskOwner(user._id as string, task)

  if (args.isPublic) {
    await assertOwnerCanWriteTask(ctx, user, task)
    if (task.isPublic === true && task.publicToken) {
      return {
        isPublic: true,
        publicUrl: buildPublicTaskUrl(task.publicToken),
      }
    }

    const publicToken = await mintUniquePublicToken(ctx)
    await ctx.db.patch(task._id, {
      isPublic: true,
      publicToken,
      updatedAt: Date.now(),
    })

    await scheduleDomainEvent(ctx, {
      distinctId: user._id as string,
      event: 'task_public_link_updated',
      properties: {
        task_id: task._id as string,
        is_public: true,
      },
    })

    return {
      isPublic: true,
      publicUrl: buildPublicTaskUrl(publicToken),
    }
  }

  await ctx.db.patch(task._id, {
    isPublic: false,
    publicToken: undefined,
    updatedAt: Date.now(),
  })

  await scheduleDomainEvent(ctx, {
    distinctId: user._id as string,
    event: 'task_public_link_updated',
    properties: {
      task_id: task._id as string,
      is_public: false,
    },
  })

  return {
    isPublic: false,
    publicUrl: null,
  }
}
