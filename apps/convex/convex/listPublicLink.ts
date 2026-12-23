import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { resolveUser } from './lib/auth'
import { getPublicListByTokenHandler, setListPublicLinkHandler } from './lib/listPublicLink'

export const setListPublicLink = mutation({
  args: {
    teamId: v.string(),
    isPublic: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await setListPublicLinkHandler(ctx, args, user)
  },
})

export const getListByPublicToken = query({
  args: {
    token: v.string(),
  },
  handler: async (ctx, args) => {
    return await getPublicListByTokenHandler(ctx, args.token)
  },
})
