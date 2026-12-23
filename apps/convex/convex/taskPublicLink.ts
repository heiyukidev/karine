import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { resolveUser } from './lib/auth'
import { getPublicTaskByTokenHandler, setTaskPublicLinkHandler } from './lib/taskPublicLink'

export const setTaskPublicLink = mutation({
  args: {
    taskId: v.string(),
    isPublic: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await setTaskPublicLinkHandler(ctx, args, user)
  },
})

export const getTaskByPublicToken = query({
  args: {
    token: v.string(),
  },
  handler: async (ctx, args) => {
    return await getPublicTaskByTokenHandler(ctx, args.token)
  },
})
