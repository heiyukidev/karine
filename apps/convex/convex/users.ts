import { ConvexError, v } from 'convex/values'
import { omitBy, isUndefined, pick, isEmpty, keys, includes } from 'lodash'
import { mutation, query, internalMutation, internalQuery, type MutationCtx } from './_generated/server'
import { components } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { PushNotifications } from '@convex-dev/expo-push-notifications'
import { loadTeamsForUserId } from './lib/teamMemberLinks'
import { createPersonalInboxForUser } from './lib/teamWrite'
import { attachInviteeUserIdForEmail } from './lib/contactSync'
import { scheduleDomainEvent } from './lib/productAnalytics'
import { userEmailFields } from './lib/userEmail'
import { normalizeContactEmail } from './lib/contactTokens'
import { getUserTeamIds, resolveUser } from './lib/auth'
import { updateReviewTimesForUser } from './lib/reviewCompletion'
import { reviewTimeValidator, weeklyReviewTimeValidator } from './lib/reviewValidators'
import { getDocById } from './lib/getDocById'

const pushNotifications = new PushNotifications(components.pushNotifications)

export const upsertByClerkId = internalMutation({
  args: {
    clerkId: v.string(),
    firstName: v.string(),
    lastName: v.string(),
    email: v.string(),
    isActive: v.optional(v.boolean()),
    isBlocked: v.optional(v.boolean()),
    isEmailValid: v.optional(v.boolean()),
    isAgreeingToTermsOfService: v.optional(v.boolean()),
    subscriptionEndAt: v.optional(v.number()),
    pictureUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', args.clerkId))
      .unique()

    if (existing) {
      const patch = omitBy(
        {
          firstName: args.firstName,
          lastName: args.lastName,
          email: args.email,
          emailNormalized: normalizeContactEmail(args.email),
          isActive: args.isActive,
          isBlocked: args.isBlocked,
          isEmailValid: args.isEmailValid,
          isAgreeingToTermsOfService: args.isAgreeingToTermsOfService,
          subscriptionEndAt: args.subscriptionEndAt,
          pictureUrl: args.pictureUrl,
        },
        isUndefined,
      )
      await ctx.db.patch(existing._id, patch)
      await scheduleDomainEvent(ctx, {
        distinctId: String(existing._id),
        event: 'user_upserted_by_clerk_internal',
        properties: { branch: 'patch' },
      })
      return existing._id
    }

    const id = await ctx.db.insert('users', {
      clerkId: args.clerkId,
      firstName: args.firstName,
      lastName: args.lastName,
      ...userEmailFields(args.email),
      isActive: args.isActive ?? true,
      isBlocked: args.isBlocked ?? false,
      isEmailValid: args.isEmailValid ?? true,
      isAgreeingToTermsOfService: args.isAgreeingToTermsOfService ?? false,
      subscriptionEndAt: args.subscriptionEndAt,
      pictureUrl: args.pictureUrl,
    })
    await scheduleDomainEvent(ctx, {
      distinctId: String(id),
      event: 'user_upserted_by_clerk_internal',
      properties: { branch: 'insert' },
    })
    return id
  },
})

export const getByClerkId = internalQuery({
  args: { clerkId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', args.clerkId))
      .unique()
  },
})

/** The Lists a User belongs to, for an MCP call. */
export const getTeamIdsForUser = internalQuery({
  args: { userId: v.string() },
  returns: v.array(v.string()),
  handler: async (ctx, { userId }) => getUserTeamIds(ctx, userId),
})

export const getById = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, args): Promise<Doc<'users'> | null> => {
    try {
      return await getDocById(ctx, 'users', args.id)
    } catch {
      return null
    }
  },
})

export const updateProfile = internalMutation({
  args: {
    clerkId: v.string(),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    pictureUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', args.clerkId))
      .unique()

    if (!existing) return null

    const patch: Record<string, string> = {}
    if (args.firstName !== undefined) patch.firstName = args.firstName
    if (args.lastName !== undefined) patch.lastName = args.lastName
    if (args.pictureUrl !== undefined) patch.pictureUrl = args.pictureUrl

    await ctx.db.patch(existing._id, patch)
    if (keys(patch).length > 0) {
      await scheduleDomainEvent(ctx, {
        distinctId: String(existing._id),
        event: 'user_profile_updated_internal',
        properties: { field_count: keys(patch).length },
      })
    }
    return existing._id
  },
})

const EXPO_PUSH_TOKEN_PREFIX = 'ExponentPushToken['

export const recordPushNotificationToken = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const token = args.token
    if (!token.startsWith(EXPO_PUSH_TOKEN_PREFIX) || !token.endsWith(']')) {
      throw new Error('Invalid Expo push token format')
    }

    const identity = await ctx.auth.getUserIdentity()
    if (!identity) throw new ConvexError('Not authenticated')

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!user) throw new ConvexError('User not found')

    await pushNotifications.recordToken(ctx, {
      userId: user._id,
      pushToken: token,
    })
    await scheduleDomainEvent(ctx, {
      distinctId: user._id as string,
      event: 'push_token_registered',
      properties: { provider: 'expo' },
    })
  },
})

export const getCurrentUserProfile = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return null

    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()

    if (!user) return null

    const teams = await loadTeamsForUserId(ctx, user._id as string)

    return {
      ...pick(user, ['clerkId', 'firstName', 'lastName', 'email', 'pictureUrl']),
      _id: user._id,
      appearance: user.appearance ?? 'light',
      shareUpdateChannel: user.shareUpdateChannel ?? 'push',
      teams,
    }
  },
})

export const linkClerkId = internalMutation({
  args: {
    id: v.string(),
    clerkId: v.string(),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    email: v.optional(v.string()),
    isEmailValid: v.optional(v.boolean()),
    pictureUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let existing = null
    try {
      existing = await getDocById(ctx, 'users', args.id)
    } catch {}
    if (!existing) return null

    const patch = omitBy(
      {
        clerkId: args.clerkId,
        firstName: args.firstName,
        lastName: args.lastName,
        email: args.email,
        emailNormalized: args.email !== undefined ? normalizeContactEmail(args.email) : undefined,
        isEmailValid: args.isEmailValid,
        pictureUrl: args.pictureUrl,
      },
      isUndefined,
    )
    await ctx.db.patch(existing._id, patch)
    await scheduleDomainEvent(ctx, {
      distinctId: String(existing._id),
      event: 'user_clerk_linked',
      properties: {},
    })
    return existing._id
  },
})

export const getByEmail = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query('users')
      .withIndex('by_email', (q) => q.eq('email', args.email))
      .unique()
  },
})

const shareUpdateChannelValidator = v.union(v.literal('push'), v.literal('email'), v.literal('both'))

export const updateShareUpdateChannelForCurrentUserHandler = async (
  ctx: MutationCtx,
  args: { channel: 'push' | 'email' | 'both' },
  user: Doc<'users'>,
): Promise<Id<'users'>> => {
  await ctx.db.patch(user._id, { shareUpdateChannel: args.channel })
  await scheduleDomainEvent(ctx, {
    distinctId: user._id as string,
    event: 'share_update_channel_updated',
    properties: { channel: args.channel },
  })
  return user._id
}

export const updateShareUpdateChannelForCurrentUser = mutation({
  args: { channel: shareUpdateChannelValidator },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) throw new ConvexError('Not authenticated')

    const existing = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!existing) throw new ConvexError('User not found')

    return await updateShareUpdateChannelForCurrentUserHandler(ctx, args, existing)
  },
})

export const updateAppearanceForCurrentUser = mutation({
  args: {
    appearance: v.union(v.literal('light'), v.literal('dark')),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    await ctx.db.patch(user._id, { appearance: args.appearance })
    await scheduleDomainEvent(ctx, {
      distinctId: user._id as string,
      event: 'appearance_updated',
      properties: { appearance: args.appearance },
    })
    return user._id
  },
})

/** Sets any of the three Review times; kinds left out keep their value. */
export const updateReviewTimesForCurrentUser = mutation({
  args: {
    startTheDay: v.optional(reviewTimeValidator),
    closeOut: v.optional(reviewTimeValidator),
    weeklyReview: v.optional(weeklyReviewTimeValidator),
  },
  handler: async (ctx, args) => {
    const user = await resolveUser(ctx)
    return updateReviewTimesForUser(ctx, user, args)
  },
})

export const updateProfileForCurrentUser = mutation({
  args: {
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    pictureUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) throw new ConvexError('Not authenticated')

    const existing = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    if (!existing) throw new ConvexError('User not found')

    const patch = omitBy(pick(args, ['firstName', 'lastName', 'pictureUrl']), isUndefined)

    if (!isEmpty(patch)) {
      await ctx.db.patch(existing._id, patch)
      const patchKeys = keys(patch)
      await scheduleDomainEvent(ctx, {
        distinctId: existing._id as string,
        event: 'user_profile_updated',
        properties: {
          updated_first_name: includes(patchKeys, 'firstName'),
          updated_last_name: includes(patchKeys, 'lastName'),
          updated_picture: includes(patchKeys, 'pictureUrl'),
        },
      })
    }

    return existing._id
  },
})

export const syncForCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) throw new ConvexError('Not authenticated')

    const existing = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()

    const isNewUser = !existing
    let userId: Id<'users'>

    if (existing) {
      const identityEmail = identity.email ?? undefined
      const patch: Record<string, unknown> = omitBy(
        {
          firstName: identity.givenName ?? undefined,
          lastName: identity.familyName ?? undefined,
          email: identityEmail,
          emailNormalized: identityEmail !== undefined ? normalizeContactEmail(identityEmail) : undefined,
          pictureUrl: identity.pictureUrl ?? undefined,
        },
        isUndefined,
      )
      if (!isEmpty(patch)) {
        await ctx.db.patch(existing._id, patch)
      }
      userId = existing._id
    } else {
      userId = await ctx.db.insert('users', {
        clerkId: identity.subject,
        firstName: identity.givenName ?? '',
        lastName: identity.familyName ?? '',
        ...userEmailFields(identity.email ?? ''),
        isActive: true,
        isBlocked: false,
        isEmailValid: true,
        isAgreeingToTermsOfService: false,
        pictureUrl: identity.pictureUrl,
      })
      await createPersonalInboxForUser(ctx, userId)
    }

    const user = await ctx.db.get(userId)
    if (!user) throw new Error('User sync failed')

    if (user.email && user.emailNormalized === undefined) {
      await ctx.db.patch(userId, { emailNormalized: normalizeContactEmail(user.email) })
    }

    if (user.email) {
      await attachInviteeUserIdForEmail(ctx, userId, user.email)
    }

    const teams = await loadTeamsForUserId(ctx, user._id as string)

    await scheduleDomainEvent(ctx, {
      distinctId: user._id as string,
      event: 'user_synced',
      properties: { is_new_user: isNewUser },
    })

    return { user, teams, isNewUser }
  },
})
