import { v } from 'convex/values'
import { internalAction } from './_generated/server'

const propertyValue = v.union(v.string(), v.number(), v.boolean(), v.null())

/**
 * Sends one manual PostHog event (no autocapture). Called via scheduler from mutations.
 * Configure `POSTHOG_API_KEY` and optional `POSTHOG_HOST` on the Convex deployment.
 * Default ingest is `https://eu.i.posthog.com` (not `p.karine.invalid` or other first-party subdomains).
 */
export const capture = internalAction({
  args: {
    distinctId: v.string(),
    event: v.string(),
    properties: v.optional(v.record(v.string(), propertyValue)),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const apiKey = process.env.POSTHOG_API_KEY
    if (!apiKey) {
      return null
    }
    const host = (process.env.POSTHOG_HOST ?? 'https://eu.i.posthog.com').replace(/\/$/, '')
    const properties: Record<string, unknown> = {
      distinct_id: args.distinctId,
      ...args.properties,
    }
    const res = await fetch(`${host}/capture/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        event: args.event,
        properties,
      }),
    })
    if (!res.ok) {
      console.warn('[posthog] capture failed', res.status, await res.text().catch(() => ''))
    }
    return null
  },
})

export const setPersonProperties = internalAction({
  args: {
    distinctId: v.string(),
    properties: v.record(v.string(), propertyValue),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const apiKey = process.env.POSTHOG_API_KEY
    if (!apiKey) {
      return null
    }
    const host = (process.env.POSTHOG_HOST ?? 'https://eu.i.posthog.com').replace(/\/$/, '')
    const res = await fetch(`${host}/capture/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        event: '$identify',
        properties: {
          distinct_id: args.distinctId,
          $set: args.properties,
        },
      }),
    })
    if (!res.ok) {
      console.warn('[posthog] identify failed', res.status, await res.text().catch(() => ''))
    }
    return null
  },
})
