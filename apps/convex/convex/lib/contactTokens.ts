import { trim } from 'lodash'

const base64UrlEncode = (input: Uint8Array): string => {
  let binary = ''
  for (let i = 0; i < input.length; i++) {
    binary += String.fromCharCode(input[i]!)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export const normalizeContactEmail = (email: string): string => trim(email).toLowerCase()

export const generateInviteToken = (): string => {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return base64UrlEncode(bytes)
}

export const hashInviteToken = async (token: string): Promise<string> => {
  const data = new TextEncoder().encode(token)
  const hashBuffer = await crypto.subtle.digest('SHA-256', data)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const buildContactInviteAcceptUrl = (token: string): string => {
  const raw = process.env.SITE_URL ?? 'http://localhost:5173'
  const base = trim(raw).replace(/\/$/, '')
  return `${base}/settings/contacts/accept?token=${encodeURIComponent(token)}`
}

export const CONTACT_REFUSE_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000

export const formatInviterDisplayName = (args: { firstName: string; lastName: string; email: string }): string => {
  const name = trim(`${args.firstName} ${args.lastName}`)
  return name.length > 0 ? name : args.email
}
