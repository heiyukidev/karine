import { trim } from 'lodash'

import type { MutationCtx } from '../_generated/server'

const MAX_EMAIL_LENGTH = 254
const MAX_FIELD_LENGTH = 500
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type EarlyAccessSignup = { email: string; placement?: string; pageUrl?: string }

const optionalField = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = trim(value)
  return trimmed === '' ? undefined : trimmed.slice(0, MAX_FIELD_LENGTH)
}

/** Reads the marketing site's signup body; null when the email is missing or malformed. */
export const parseEarlyAccessSignup = (body: unknown): EarlyAccessSignup | null => {
  if (typeof body !== 'object' || body === null) return null
  const raw = (body as Record<string, unknown>).email
  if (typeof raw !== 'string') return null
  const email = trim(raw).toLowerCase()
  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_SHAPE.test(email)) return null
  const fields = body as Record<string, unknown>
  return { email, placement: optionalField(fields.placement), pageUrl: optionalField(fields.pageUrl) }
}

/** Signups accepted per rolling hour across all callers; a cheap ceiling on bot floods. */
export const EARLY_ACCESS_SIGNUPS_PER_HOUR = 100
const HOUR_MS = 60 * 60 * 1000

export type EarlyAccessOutcome = 'stored' | 'duplicate' | 'limited'

/** Stores one row per email; a repeat signup keeps the first row. */
export const recordEarlyAccessSignupHandler = async (
  ctx: MutationCtx,
  signup: EarlyAccessSignup,
): Promise<EarlyAccessOutcome> => {
  const existing = await ctx.db
    .query('earlyAccessSignups')
    .withIndex('by_email', (q) => q.eq('email', signup.email))
    .unique()
  if (existing !== null) return 'duplicate'
  const lastHour = await ctx.db
    .query('earlyAccessSignups')
    .withIndex('by_creation_time', (q) => q.gt('_creationTime', Date.now() - HOUR_MS))
    .take(EARLY_ACCESS_SIGNUPS_PER_HOUR)
  if (lastHour.length >= EARLY_ACCESS_SIGNUPS_PER_HOUR) return 'limited'
  await ctx.db.insert('earlyAccessSignups', signup)
  return 'stored'
}
