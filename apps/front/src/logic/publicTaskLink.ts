import { trim } from 'lodash'

const resolveSiteOrigin = (): string => {
  const configured = import.meta.env.VITE_APP_URL
  if (configured) {
    try {
      return new URL(configured).origin
    } catch {
      // fall through
    }
  }
  if (typeof window !== 'undefined') {
    return window.location.origin
  }
  return 'https://karine.invalid'
}

export const buildPublicTaskUrl = (token: string): string => {
  const base = trim(resolveSiteOrigin()).replace(/\/$/, '')
  return `${base}/p/${encodeURIComponent(token)}`
}
