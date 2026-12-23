import { includes, trim } from 'lodash'
import type { NotificationAction } from '@karine/types/notification-action'

export type { NotificationAction }

export type NotificationActionTokenPayload = {
  userId: string
  taskId: string
  occurrenceDueTime?: number
  allowedActions: NotificationAction[]
  exp: number
}

const TOKEN_VERSION = 1
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000

const getSecret = (): string | null => {
  const raw = process.env.NOTIFICATION_ACTION_TOKEN_SECRET
  if (raw === undefined || trim(raw) === '') return null
  return trim(raw)
}

const base64UrlEncode = (input: Uint8Array | string): string => {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const base64UrlDecode = (input: string): Uint8Array<ArrayBuffer> => {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/')
  const padLength = padded.length % 4 === 0 ? 0 : 4 - (padded.length % 4)
  const normalized = padLength === 0 ? padded : `${padded}${'='.repeat(padLength)}`
  const binary = atob(normalized)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

const signPayload = async (payloadB64: string, secret: string): Promise<string> => {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64))
  return base64UrlEncode(new Uint8Array(signature))
}

const verifySignature = async (payloadB64: string, signatureB64: string, secret: string): Promise<boolean> => {
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    )
    return crypto.subtle.verify('HMAC', key, base64UrlDecode(signatureB64), new TextEncoder().encode(payloadB64))
  } catch {
    return false
  }
}

export const mintNotificationActionToken = async (args: {
  userId: string
  taskId: string
  action: NotificationAction
  occurrenceDueTime?: number
}): Promise<string | null> => {
  const secret = getSecret()
  if (!secret) return null

  const payload = {
    v: TOKEN_VERSION,
    userId: args.userId,
    taskId: args.taskId,
    ...(args.occurrenceDueTime !== undefined ? { occurrenceDueTime: args.occurrenceDueTime } : {}),
    allowedActions: [args.action],
    exp: Date.now() + TOKEN_TTL_MS,
  }

  const payloadB64 = base64UrlEncode(JSON.stringify(payload))
  const signature = await signPayload(payloadB64, secret)
  return `${payloadB64}.${signature}`
}

export const verifyNotificationActionToken = async (
  token: string,
  action: NotificationAction,
): Promise<NotificationActionTokenPayload | null> => {
  const secret = getSecret()
  if (!secret) return null

  const dotIndex = token.indexOf('.')
  if (dotIndex <= 0 || dotIndex === token.length - 1) return null

  const payloadB64 = token.slice(0, dotIndex)
  const signatureB64 = token.slice(dotIndex + 1)

  let signatureValid = false
  try {
    signatureValid = await verifySignature(payloadB64, signatureB64, secret)
  } catch {
    return null
  }
  if (!signatureValid) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)))
  } catch {
    return null
  }

  if (typeof parsed !== 'object' || parsed === null) return null
  const record = parsed as Record<string, unknown>
  if (record.v !== TOKEN_VERSION) return null
  if (typeof record.userId !== 'string' || typeof record.taskId !== 'string') return null
  if (typeof record.exp !== 'number' || record.exp < Date.now()) return null
  if (!Array.isArray(record.allowedActions)) return null
  if (record.allowedActions.length !== 1 || !includes(record.allowedActions, action)) return null

  return {
    userId: record.userId,
    taskId: record.taskId,
    occurrenceDueTime: typeof record.occurrenceDueTime === 'number' ? record.occurrenceDueTime : undefined,
    allowedActions: [action],
    exp: record.exp,
  }
}
