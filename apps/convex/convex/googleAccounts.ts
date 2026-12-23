import { ConvexError, v } from 'convex/values'
import { compact, filter, groupBy, keys, map, omit, uniqBy } from 'lodash'
import { internalMutation, internalQuery, query } from './_generated/server'
import { scheduleDomainEvent } from './lib/productAnalytics'
import { getDocById } from './lib/getDocById'

const REQUIRED_SCOPES = ['https://www.googleapis.com/auth/calendar.readonly']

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
    userId: v.string(),
    accountEmail: v.string(),
    refresh_token: v.string(),
    scope: v.string(),
    isLegacyOnly: v.optional(v.boolean()),
    legacyReminderLastSentAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const byUserAndEmail = await ctx.db
      .query('googleAccounts')
      .withIndex('by_userId_accountEmail', (q) => q.eq('userId', args.userId).eq('accountEmail', args.accountEmail))
      .unique()

    if (byUserAndEmail) {
      await ctx.db.patch(byUserAndEmail._id, {
        refresh_token: args.refresh_token,
        scope: args.scope,
        isLegacyOnly: args.isLegacyOnly ?? byUserAndEmail.isLegacyOnly,
        legacyReminderLastSentAt: args.legacyReminderLastSentAt,
      })
      await scheduleDomainEvent(ctx, {
        distinctId: args.userId,
        event: 'google_account_upserted_internal',
        properties: { google_account_id: String(byUserAndEmail._id), branch: 'patch' },
      })
      return byUserAndEmail._id
    }

    const id = await ctx.db.insert('googleAccounts', {
      userId: args.userId,
      accountEmail: args.accountEmail,
      refresh_token: args.refresh_token,
      scope: args.scope,
      isLegacyOnly: args.isLegacyOnly ?? false,
      legacyReminderLastSentAt: args.legacyReminderLastSentAt,
    })
    await scheduleDomainEvent(ctx, {
      distinctId: args.userId,
      event: 'google_account_upserted_internal',
      properties: { google_account_id: String(id), branch: 'insert' },
    })
    return id
  },
})

export const getById = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    try {
      return await getDocById(ctx, 'googleAccounts', args.id)
    } catch {
      return null
    }
  },
})

export const listByUserId = internalQuery({
  args: {
    userId: v.string(),
    fallbackUserId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const primary = await ctx.db
      .query('googleAccounts')
      .withIndex('by_userId', (q) => q.eq('userId', args.userId))
      .collect()

    if (!args.fallbackUserId) return primary

    const fallback = await ctx.db
      .query('googleAccounts')
      .withIndex('by_userId', (q) => q.eq('userId', args.fallbackUserId!))
      .collect()

    return uniqBy([...primary, ...fallback], '_id')
  },
})

export const findByUserAndEmail = internalQuery({
  args: {
    userId: v.string(),
    accountEmail: v.string(),
    fallbackUserId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const primary = await ctx.db
      .query('googleAccounts')
      .withIndex('by_userId_accountEmail', (q) => q.eq('userId', args.userId).eq('accountEmail', args.accountEmail))
      .unique()

    if (primary || !args.fallbackUserId) return primary

    return ctx.db
      .query('googleAccounts')
      .withIndex('by_userId_accountEmail', (q) =>
        q.eq('userId', args.fallbackUserId!).eq('accountEmail', args.accountEmail),
      )
      .unique()
  },
})

export const findByAccountEmail = internalQuery({
  args: {
    accountEmail: v.string(),
  },
  handler: async (ctx, args) =>
    ctx.db
      .query('googleAccounts')
      .withIndex('by_accountEmail', (q) => q.eq('accountEmail', args.accountEmail))
      .collect(),
})

export const update = internalMutation({
  args: {
    id: v.string(),
    userId: v.optional(v.string()),
    refresh_token: v.optional(v.string()),
    scope: v.optional(v.string()),
    isLegacyOnly: v.optional(v.boolean()),
    legacyReminderLastSentAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    let doc
    try {
      doc = await getDocById(ctx, 'googleAccounts', args.id)
    } catch {}
    if (!doc) return null

    const patch: Record<string, unknown> = {}
    if (args.userId !== undefined) patch.userId = args.userId
    if (args.refresh_token !== undefined) patch.refresh_token = args.refresh_token
    if (args.scope !== undefined) patch.scope = args.scope
    if (args.isLegacyOnly !== undefined) patch.isLegacyOnly = args.isLegacyOnly
    if (args.legacyReminderLastSentAt !== undefined) patch.legacyReminderLastSentAt = args.legacyReminderLastSentAt

    await ctx.db.patch(doc._id, patch)
    const significant = omit(patch, ['refresh_token'])
    if (keys(significant).length > 0) {
      await scheduleDomainEvent(ctx, {
        distinctId: doc.userId,
        event: 'google_account_updated_internal',
        properties: {
          google_account_id: String(doc._id),
          field_count: keys(significant).length,
        },
      })
    }
    return await ctx.db.get(doc._id)
  },
})

export const listAccountsForCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const user = await resolveUser(ctx)
    const accounts = await ctx.db
      .query('googleAccounts')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .collect()
    const calendars = await ctx.db
      .query('googleCalendars')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .collect()
    const calendarsByAccountId = groupBy(calendars, 'googleAccountId')
    return map(accounts, (account) => {
      const safe = omit(account, 'refresh_token')
      const grantedScopes = compact((safe.scope || '').split(' '))
      const missingRequiredScopes = filter(REQUIRED_SCOPES, (s) => !grantedScopes.includes(s))
      return {
        ...safe,
        email: safe.accountEmail,
        grantedScopes,
        missingRequiredScopes,
        isProperlyConnected: missingRequiredScopes.length === 0,
        calendars: calendarsByAccountId[account._id] ?? [],
      }
    })
  },
})
