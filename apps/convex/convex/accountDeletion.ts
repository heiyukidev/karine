import { ConvexError, v } from 'convex/values'

import { internal } from './_generated/api'
import { internalAction, internalMutation, internalQuery, mutation } from './_generated/server'
import { runAccountDeletionStep, startAccountDeletion } from './lib/accountDeletion'
import { deletePostHogPersonByDistinctId, revokeGoogleGrant } from './lib/accountDeletionExternal'

const CLERK_API_URL = 'https://api.clerk.com/v1'
const POSTHOG_DELETE_MAX_ATTEMPTS = 5
const POSTHOG_DELETE_RETRY_DELAY_MS = 60_000
const DEFAULT_POSTHOG_APP_HOST = 'https://eu.posthog.com'

const envValue = (name: string): string | undefined => {
  const value = process.env[name]?.trim()
  return value ? value : undefined
}

/** Settings path: starts deleting the signed-in user's account and their Clerk user (ADR-0015). */
export const deleteCurrentUser = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) throw new ConvexError('Not authenticated')
    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', identity.subject))
      .unique()
    // A repeated request, after the first one started deletion, is a no-op rather than an error.
    if (user) {
      await startAccountDeletion(ctx, user, { deleteClerkUser: true })
    }
    return null
  },
})

/** Clerk `user.deleted` webhook path. The Clerk user is already gone. */
export const startForClerkUser = internalMutation({
  args: { clerkId: v.string() },
  returns: v.null(),
  handler: async (ctx, { clerkId }) => {
    const user = await ctx.db
      .query('users')
      .withIndex('by_clerkId', (q) => q.eq('clerkId', clerkId))
      .unique()
    if (user) {
      await startAccountDeletion(ctx, user, { deleteClerkUser: false })
    }
    return null
  },
})

/** One batch of one deletion step; reschedules itself until the account is gone. */
export const runStep = internalMutation({
  args: {
    userId: v.id('users'),
    /** The step to run, by name; absent for the first. */
    stepName: v.optional(v.string()),
    /**
     * A step number, from runs scheduled before steps had names. Numbers changed meaning when steps were removed, so
     * such a run starts over from the first step.
     */
    step: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { userId, stepName }) => {
    const next = await runAccountDeletionStep(ctx, userId, stepName)
    if (next !== null) {
      await ctx.scheduler.runAfter(0, internal.accountDeletion.runStep, { userId, stepName: next })
    }
    return null
  },
})

export const deleteClerkUser = internalAction({
  args: { clerkId: v.string() },
  returns: v.null(),
  handler: async (_ctx, { clerkId }) => {
    const secretKey = process.env.CLERK_SECRET_KEY
    if (!secretKey) {
      throw new Error('CLERK_SECRET_KEY is not set; the Clerk user was not deleted')
    }
    const response = await fetch(`${CLERK_API_URL}/users/${encodeURIComponent(clerkId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${secretKey}` },
    })
    // 404: the user was already deleted in Clerk, which is the outcome we want.
    if (!response.ok && response.status !== 404) {
      const body = await response.text()
      throw new Error(`Clerk user delete failed: ${response.status} ${body.slice(0, 300)}`)
    }
    return null
  },
})

/** Whether any Karine user still holds a Google token for this account. */
export const isGoogleEmailInUse = internalQuery({
  args: { email: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { email }) => {
    const account = await ctx.db
      .query('googleAccounts')
      .withIndex('by_accountEmail', (q) => q.eq('accountEmail', email))
      .first()
    return account !== null
  },
})

/** Stops a deleted user's Calendar push channels and revokes their Google grant. Best effort: logs, does not retry. */
export const revokeGoogleAccess = internalAction({
  args: {
    refreshToken: v.string(),
    email: v.optional(v.string()),
    channels: v.array(v.object({ id: v.string(), resourceId: v.string() })),
  },
  returns: v.null(),
  handler: async (ctx, { refreshToken, email, channels }) => {
    const clientId = envValue('GOOGLE_CLIENT_ID')
    const clientSecret = envValue('GOOGLE_CLIENT_SECRET')
    try {
      const outcome = await revokeGoogleGrant(fetch, {
        refreshToken,
        email,
        channels,
        client: clientId && clientSecret ? { id: clientId, secret: clientSecret } : null,
        isEmailInUse: async (accountEmail) =>
          await ctx.runQuery(internal.accountDeletion.isGoogleEmailInUse, { email: accountEmail }),
      })
      console.info('account deletion: Google access', { ...outcome, channels: channels.length })
    } catch (error) {
      console.error('account deletion: Google revoke failed', { error: String(error) })
    }
    return null
  },
})

/**
 * Deletes the PostHog person and their events. Needs a personal API key with
 * `person:write` (POSTHOG_PERSONAL_API_KEY) and POSTHOG_PROJECT_ID; skipped when unset.
 */
export const deletePostHogPerson = internalAction({
  args: { distinctId: v.string(), attempt: v.number() },
  returns: v.null(),
  handler: async (ctx, { distinctId, attempt }) => {
    const personalApiKey = envValue('POSTHOG_PERSONAL_API_KEY')
    const projectId = envValue('POSTHOG_PROJECT_ID')
    if (!personalApiKey || !projectId) {
      console.warn('account deletion: PostHog personal API key or project id not set, skipping the person', {
        distinctId,
      })
      return null
    }
    const host = envValue('POSTHOG_APP_HOST') ?? DEFAULT_POSTHOG_APP_HOST
    try {
      const outcome = await deletePostHogPersonByDistinctId(fetch, { host, projectId, personalApiKey }, distinctId)
      console.info('account deletion: PostHog person', { distinctId, outcome })
    } catch (error) {
      if (attempt >= POSTHOG_DELETE_MAX_ATTEMPTS) {
        throw error
      }
      await ctx.scheduler.runAfter(
        POSTHOG_DELETE_RETRY_DELAY_MS * attempt,
        internal.accountDeletion.deletePostHogPerson,
        {
          distinctId,
          attempt: attempt + 1,
        },
      )
    }
    return null
  },
})
