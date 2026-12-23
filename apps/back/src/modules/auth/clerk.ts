import { requireAuth } from '@clerk/express'

// Middleware to require authentication on routes
export const requireClerkAuth = requireAuth()
