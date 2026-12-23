import { ConvexError, v } from 'convex/values'
import { compact, find, includes, keys, omit, uniqBy } from 'lodash'
import { internalMutation, internalQuery, mutation } from './_generated/server'
import type { Doc } from './_generated/dataModel'
import { scheduleDomainEvent } from './lib/productAnalytics'
import { getDocById } from './lib/getDocById'

const resolveUser = async (ctx: any) => {
  const identity = await ctx.auth.getUserIdentity()
  if (!identity) throw new ConvexError('Not authenticated')
  const user = await ctx.db
    .query('users')
    .withIndex('by_clerkId', (q: any) => q.eq('clerkId', identity.subject))
    .unique()
  if (!user) throw new ConvexError('User not found')
  return user
}

export const upsert = internalMutation({
  args: {
    googleAccountId: v.string(),
    userId: v.string(),
    calendarName: v.string(),
    calendarId: v.string(),
    targetTeamId: v.optional(v.string()),
    syncToken: v.optional(v.string()),
    webhookResourceId: v.optional(v.string()),
    webhookChannelId: v.optional(v.string()),
    webhookExpiration: v.optional(v.string()),
    isWebhookSupported: v.optional(v.boolean()),
    isSyncActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert('googleCalendars', {
      googleAccountId: args.googleAccountId,
      userId: args.userId,
      calendarName: args.calendarName,
      calendarId: args.calendarId,
      targetTeamId: args.targetTeamId,
      syncToken: args.syncToken ?? '',
      webhookResourceId: args.webhookResourceId ?? '',
      webhookChannelId: args.webhookChannelId ?? '',
      webhookExpiration: args.webhookExpiration ?? '',
      isWebhookSupported: args.isWebhookSupported ?? true,
      isSyncActive: args.isSyncActive ?? true,
    })
    await scheduleDomainEvent(ctx, {
      distinctId: args.userId,
      event: 'google_calendar_row_created',
      properties: { google_calendar_id: String(id) },
    })
    return id
  },
})

export const getById = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, args): Promise<Doc<'googleCalendars'> | null> => {
    try {
      return await getDocById(ctx, 'googleCalendars', args.id)
    } catch {
      return null
    }
  },
})

export const listAll = internalQuery({
  args: {},
  handler: async (ctx) => ctx.db.query('googleCalendars').collect(),
})

export const listByUserId = internalQuery({
  args: {
    userId: v.string(),
    fallbackUserId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const primary = await ctx.db
      .query('googleCalendars')
      .withIndex('by_userId', (q) => q.eq('userId', args.userId))
      .collect()

    if (!args.fallbackUserId) return primary

    const fallback = await ctx.db
      .query('googleCalendars')
      .withIndex('by_userId', (q) => q.eq('userId', args.fallbackUserId!))
      .collect()

    return uniqBy([...primary, ...fallback], '_id')
  },
})

export const listByGoogleAccountId = internalQuery({
  args: { googleAccountId: v.string() },
  handler: async (ctx, args) =>
    ctx.db
      .query('googleCalendars')
      .withIndex('by_googleAccountId', (q) => q.eq('googleAccountId', args.googleAccountId))
      .collect(),
})

export const findByUserAndCalendarId = internalQuery({
  args: {
    userId: v.string(),
    calendarId: v.string(),
    fallbackUserId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const candidates = await ctx.db
      .query('googleCalendars')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', args.calendarId))
      .collect()

    const userIds = compact([args.userId, args.fallbackUserId])
    return find(candidates, (c) => userIds.includes(c.userId)) ?? null
  },
})

export const findByAccountIdsAndCalendarId = internalQuery({
  args: {
    googleAccountIds: v.array(v.string()),
    calendarId: v.string(),
  },
  handler: async (ctx, args) => {
    const candidates = await ctx.db
      .query('googleCalendars')
      .withIndex('by_calendarId', (q) => q.eq('calendarId', args.calendarId))
      .collect()

    return find(candidates, (c) => args.googleAccountIds.includes(c.googleAccountId)) ?? null
  },
})

export const findByWebhookIds = internalQuery({
  args: {
    webhookResourceId: v.string(),
    webhookChannelId: v.string(),
  },
  handler: async (ctx, args) => {
    const candidates = await ctx.db
      .query('googleCalendars')
      .withIndex('by_webhookResourceId', (q) => q.eq('webhookResourceId', args.webhookResourceId))
      .collect()

    return find(candidates, (c) => c.webhookChannelId === args.webhookChannelId) ?? null
  },
})

export const findByAccountIdsAndWebhookResourceId = internalQuery({
  args: {
    googleAccountIds: v.array(v.string()),
    webhookResourceId: v.string(),
  },
  handler: async (ctx, args) => {
    const candidates = await ctx.db
      .query('googleCalendars')
      .withIndex('by_webhookResourceId', (q) => q.eq('webhookResourceId', args.webhookResourceId))
      .collect()

    return find(candidates, (c) => args.googleAccountIds.includes(c.googleAccountId)) ?? null
  },
})

export const update = internalMutation({
  args: {
    id: v.string(),
    userId: v.optional(v.string()),
    calendarName: v.optional(v.string()),
    targetTeamId: v.optional(v.string()),
    syncToken: v.optional(v.string()),
    webhookResourceId: v.optional(v.string()),
    webhookChannelId: v.optional(v.string()),
    webhookExpiration: v.optional(v.string()),
    isWebhookSupported: v.optional(v.boolean()),
    isSyncActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    let doc
    try {
      doc = await getDocById(ctx, 'googleCalendars', args.id)
    } catch {}
    if (!doc) return null

    const patch: Record<string, unknown> = {}
    if (args.userId !== undefined) patch.userId = args.userId
    if (args.calendarName !== undefined) patch.calendarName = args.calendarName
    if (args.targetTeamId !== undefined) patch.targetTeamId = args.targetTeamId
    if (args.syncToken !== undefined) patch.syncToken = args.syncToken
    if (args.webhookResourceId !== undefined) patch.webhookResourceId = args.webhookResourceId
    if (args.webhookChannelId !== undefined) patch.webhookChannelId = args.webhookChannelId
    if (args.webhookExpiration !== undefined) patch.webhookExpiration = args.webhookExpiration
    if (args.isWebhookSupported !== undefined) patch.isWebhookSupported = args.isWebhookSupported
    if (args.isSyncActive !== undefined) patch.isSyncActive = args.isSyncActive

    await ctx.db.patch(doc._id, patch)
    const significantPatch = omit(patch, ['syncToken'])
    if (keys(significantPatch).length > 0) {
      await scheduleDomainEvent(ctx, {
        distinctId: doc.userId,
        event: 'google_calendar_row_updated',
        properties: {
          google_calendar_id: String(doc._id),
          field_count: keys(significantPatch).length,
        },
      })
    }
    return await ctx.db.get(doc._id)
  },
})

export const updateCalendarSyncForCurrentUser = mutation({
  args: {
    calendarId: v.string(),
    isSyncActive: v.optional(v.boolean()),
    targetTeamId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (args.isSyncActive === undefined && args.targetTeamId === undefined) {
      throw new Error('At least one field (isSyncActive or targetTeamId) is required')
    }

    const user = await resolveUser(ctx)
    let calendar
    try {
      calendar = await getDocById(ctx, 'googleCalendars', args.calendarId)
    } catch {
      calendar = null
    }
    if (!calendar || calendar.userId !== user._id) {
      throw new Error('Calendar not found')
    }

    if (args.targetTeamId !== undefined) {
      const team = await getDocById(ctx, 'teams', args.targetTeamId)
      if (!team) {
        throw new Error('You do not have access to this team')
      }
      const hasAccess = includes(team.memberIds, user._id) || includes(team.ownerIds, user._id)
      if (!hasAccess) {
        throw new Error('You do not have access to this team')
      }
    }

    const patch: Record<string, unknown> = {}
    if (args.isSyncActive !== undefined) patch.isSyncActive = args.isSyncActive
    if (args.targetTeamId !== undefined) patch.targetTeamId = args.targetTeamId

    await ctx.db.patch(calendar._id, patch)
    await scheduleDomainEvent(ctx, {
      distinctId: user._id as string,
      event: 'google_calendar_sync_settings_updated',
      properties: {
        google_calendar_id: String(calendar._id),
        ...(args.isSyncActive !== undefined ? { sync_active: args.isSyncActive } : {}),
        ...(args.targetTeamId !== undefined ? { team_changed: true } : {}),
      },
    })
    return await ctx.db.get(calendar._id)
  },
})
