import { describe, expect, it } from 'vitest'
import { Webhook } from 'svix'

import { readClerkWebhook } from './clerkWebhook'

const secret = `whsec_${Buffer.from('karine-test-webhook-secret').toString('base64')}`

const signedHeaders = (body: string, signingSecret = secret) => {
  const id = 'msg_test'
  const timestamp = new Date()
  const signature = new Webhook(signingSecret).sign(id, timestamp, body)
  const values: Record<string, string> = {
    'svix-id': id,
    'svix-timestamp': String(Math.floor(timestamp.getTime() / 1000)),
    'svix-signature': signature,
  }
  return { get: (name: string) => values[name] ?? null }
}

describe('readClerkWebhook', () => {
  it('reads a signed user.deleted event as an account deletion', () => {
    const body = JSON.stringify({ type: 'user.deleted', data: { id: 'user_clerk_1', deleted: true } })
    expect(readClerkWebhook(secret, body, signedHeaders(body))).toEqual({
      kind: 'user_deleted',
      clerkId: 'user_clerk_1',
    })
  })

  it('rejects a body signed with another secret', () => {
    const body = JSON.stringify({ type: 'user.deleted', data: { id: 'user_clerk_1' } })
    const otherSecret = `whsec_${Buffer.from('someone-else-entirely').toString('base64')}`
    expect(readClerkWebhook(secret, body, signedHeaders(body, otherSecret))).toEqual({ kind: 'invalid_signature' })
  })

  it('rejects a body changed after signing', () => {
    const signed = JSON.stringify({ type: 'user.updated', data: { id: 'user_clerk_1' } })
    const tampered = JSON.stringify({ type: 'user.deleted', data: { id: 'user_clerk_1' } })
    expect(readClerkWebhook(secret, tampered, signedHeaders(signed))).toEqual({ kind: 'invalid_signature' })
  })

  it('rejects a request without svix headers', () => {
    const body = JSON.stringify({ type: 'user.deleted', data: { id: 'user_clerk_1' } })
    expect(readClerkWebhook(secret, body, { get: () => null })).toEqual({ kind: 'invalid_signature' })
  })

  it('ignores other events', () => {
    const body = JSON.stringify({ type: 'user.created', data: { id: 'user_clerk_1' } })
    expect(readClerkWebhook(secret, body, signedHeaders(body))).toEqual({ kind: 'ignored', type: 'user.created' })
  })

  it('says when no secret is configured, without trusting the body', () => {
    const body = JSON.stringify({ type: 'user.deleted', data: { id: 'user_clerk_1' } })
    expect(readClerkWebhook(undefined, body, signedHeaders(body))).toEqual({ kind: 'not_configured' })
  })
})
