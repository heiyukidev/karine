import { v } from 'convex/values'

import { internalMutation } from './_generated/server'
import { recordEarlyAccessSignupHandler } from './lib/earlyAccess'

export const record = internalMutation({
  args: { email: v.string(), placement: v.optional(v.string()), pageUrl: v.optional(v.string()) },
  returns: v.union(v.literal('stored'), v.literal('duplicate'), v.literal('limited')),
  handler: recordEarlyAccessSignupHandler,
})
