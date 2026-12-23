import { httpRouter } from 'convex/server'

import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { httpAction } from './_generated/server'
import { readClerkWebhook } from './lib/clerkWebhook'
import { parseEarlyAccessSignup } from './lib/earlyAccess'
import { verifyNotificationActionToken, type NotificationAction } from './lib/notificationActionToken'
import { mcpHandler } from './mcpHandler'

const MAX_NOTIFICATION_ACTION_BODY_BYTES = 4096
const MAX_ACTION_TOKEN_LENGTH = 2048

const http = httpRouter()

http.route({
  path: '/mcp',
  method: 'POST',
  handler: mcpHandler,
})

http.route({
  path: '/mcp',
  method: 'OPTIONS',
  handler: mcpHandler,
})

http.route({
  path: '/.well-known/oauth-protected-resource/mcp',
  method: 'GET',
  handler: mcpHandler,
})

http.route({
  path: '/.well-known/oauth-protected-resource/mcp',
  method: 'OPTIONS',
  handler: mcpHandler,
})

http.route({
  path: '/.well-known/oauth-authorization-server',
  method: 'GET',
  handler: mcpHandler,
})

http.route({
  path: '/.well-known/oauth-authorization-server',
  method: 'OPTIONS',
  handler: mcpHandler,
})

/** Clerk webhooks, verified with svix. `user.deleted` starts account deletion (ADR-0015). */
http.route({
  path: '/clerk/webhook',
  method: 'POST',
  handler: httpAction(async (ctx, req) => {
    const outcome = readClerkWebhook(process.env.CLERK_WEBHOOK_SECRET, await req.text(), req.headers)
    if (outcome.kind === 'not_configured') {
      console.error('clerk webhook: CLERK_WEBHOOK_SECRET is not set')
      return new Response('Webhook not configured', { status: 500 })
    }
    if (outcome.kind === 'invalid_signature') {
      return new Response('Invalid signature', { status: 400 })
    }
    if (outcome.kind === 'user_deleted') {
      await ctx.runMutation(internal.accountDeletion.startForClerkUser, { clerkId: outcome.clerkId })
    }
    return new Response(null, { status: 204 })
  }),
})

http.route({
  path: '/notifications/action',
  method: 'POST',
  handler: httpAction(async (ctx, req) => {
    const contentLengthHeader = req.headers.get('Content-Length')
    if (contentLengthHeader !== null) {
      const contentLength = Number.parseInt(contentLengthHeader, 10)
      if (Number.isFinite(contentLength) && contentLength > MAX_NOTIFICATION_ACTION_BODY_BYTES) {
        return new Response(null, { status: 413 })
      }
    }

    const rawBody = await req.arrayBuffer()
    if (rawBody.byteLength > MAX_NOTIFICATION_ACTION_BODY_BYTES) {
      return new Response(null, { status: 413 })
    }

    let body: unknown
    try {
      body = JSON.parse(new TextDecoder().decode(rawBody))
    } catch {
      return new Response(null, { status: 400 })
    }

    const actionToken =
      typeof body === 'object' && body !== null && typeof (body as { actionToken?: unknown }).actionToken === 'string'
        ? (body as { actionToken: string }).actionToken
        : null
    const actionRaw = typeof body === 'object' && body !== null ? (body as { action?: unknown }).action : undefined
    const action = actionRaw === 'done' || actionRaw === 'archive' ? actionRaw : null

    if (!actionToken || !action || actionToken.length > MAX_ACTION_TOKEN_LENGTH) {
      return new Response(null, { status: 400 })
    }

    const payload = await verifyNotificationActionToken(actionToken, action as NotificationAction)
    if (!payload) {
      console.warn('notification action: invalid or expired token')
      return new Response(null, { status: 400 })
    }

    try {
      const mutationArgs = {
        userId: payload.userId as Id<'users'>,
        taskId: payload.taskId,
        ...(payload.occurrenceDueTime !== undefined ? { occurrenceDueTime: payload.occurrenceDueTime } : {}),
      }
      if (action === 'done') {
        await ctx.runMutation(internal.tasks.markAsCompletedForUser, mutationArgs)
      } else {
        await ctx.runMutation(internal.tasks.archiveForUser, mutationArgs)
      }
      return new Response(null, { status: 200 })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message === 'Task not found' || message === 'User not found') {
        console.warn('notification action: not found', { taskId: payload.taskId, message })
        return new Response(null, { status: 404 })
      }
      if (message === 'Access denied') {
        console.warn('notification action: access denied', { taskId: payload.taskId })
        return new Response(null, { status: 403 })
      }
      console.error('notification action failed', { taskId: payload.taskId, message })
      return new Response(null, { status: 400 })
    }
  }),
})

/** The karine.invalid early access form posts here from another origin, so it answers CORS. */
const EARLY_ACCESS_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

http.route({
  path: '/early-access',
  method: 'OPTIONS',
  handler: httpAction(async () => new Response(null, { status: 204, headers: EARLY_ACCESS_CORS })),
})

http.route({
  path: '/early-access',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const signup = parseEarlyAccessSignup(await request.json().catch(() => null))
    if (signup === null) {
      return new Response('Invalid email', { status: 400, headers: EARLY_ACCESS_CORS })
    }
    const outcome = await ctx.runMutation(internal.earlyAccess.record, signup)
    if (outcome === 'limited') {
      return new Response('Too many signups, try again later', { status: 429, headers: EARLY_ACCESS_CORS })
    }
    return new Response(null, { status: 204, headers: EARLY_ACCESS_CORS })
  }),
})

export default http
