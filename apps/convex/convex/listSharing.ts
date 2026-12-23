import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { resolveUser } from './lib/auth'
import {
  getShareStateForListHandler,
  listShareHistoryForListHandler,
  shareListToContactHandler,
  unshareListFromContactHandler,
  unshareListFromUserHandler,
} from './lib/listSharing'
import { buildPublicListUrl } from './lib/taskPublicLink'
import { isTeamOwner } from './lib/listShareAuthz'
import { getDocById } from './lib/getDocById'

export {
  revokeListShareGrantsForInviteeFromInviter,
  shareListToContactHandler,
  unshareListFromContactHandler,
  unshareListFromUserHandler,
} from './lib/listSharing'

export const shareListToContact = mutation({
  args: {
    teamId: v.string(),
    contactId: v.id('contacts'),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await shareListToContactHandler(ctx, args, user)
  },
})

export const unshareListFromContact = mutation({
  args: {
    teamId: v.string(),
    contactId: v.id('contacts'),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await unshareListFromContactHandler(ctx, args, user)
  },
})

export const unshareListFromUser = mutation({
  args: {
    teamId: v.string(),
    userId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await unshareListFromUserHandler(ctx, args, user)
  },
})

export const getShareStateForList = query({
  args: { teamId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    const state = await getShareStateForListHandler(ctx, args, user)
    if (!state) return null

    const team = await getDocById(ctx, 'teams', args.teamId)
    if (!team || !isTeamOwner(user._id, team)) return null

    return {
      ...state,
      isPublic: team.isPublic === true,
      publicToken: team.publicToken ?? null,
      publicUrl: team.isPublic === true && team.publicToken ? buildPublicListUrl(team.publicToken) : null,
    }
  },
})

export const listShareHistoryForList = query({
  args: { teamId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return await listShareHistoryForListHandler(ctx, args, user)
  },
})
