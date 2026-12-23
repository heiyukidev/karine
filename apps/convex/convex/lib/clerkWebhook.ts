import { get } from 'lodash'
import { Webhook } from 'svix'

export type ClerkWebhookOutcome =
  | { kind: 'not_configured' }
  | { kind: 'invalid_signature' }
  | { kind: 'user_deleted'; clerkId: string }
  | { kind: 'ignored'; type: string }

/**
 * Verifies a Clerk webhook with svix and says what it asks for. Only `user.deleted`
 * acts today (account deletion, ADR-0015); every other event is acknowledged and ignored.
 */
export const readClerkWebhook = (
  secret: string | undefined,
  body: string,
  headers: { get: (name: string) => string | null },
): ClerkWebhookOutcome => {
  if (!secret) {
    return { kind: 'not_configured' }
  }
  try {
    // svix 2.x returns nothing from `verify`; it throws on a bad or stale signature.
    new Webhook(secret).verify(body, {
      'svix-id': headers.get('svix-id') ?? '',
      'svix-timestamp': headers.get('svix-timestamp') ?? '',
      'svix-signature': headers.get('svix-signature') ?? '',
    })
  } catch {
    return { kind: 'invalid_signature' }
  }
  let event: unknown
  try {
    event = JSON.parse(body)
  } catch {
    return { kind: 'ignored', type: '' }
  }
  const type = String(get(event, 'type', ''))
  const clerkId = get(event, 'data.id')
  if (type === 'user.deleted' && typeof clerkId === 'string' && clerkId !== '') {
    return { kind: 'user_deleted', clerkId }
  }
  return { kind: 'ignored', type }
}
