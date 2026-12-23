import axios from 'axios'
import { get } from 'lodash'

export const isSafeGoogleOAuthRedirectUrl = (redirectUrl: string): boolean => {
  try {
    const parsed = new URL(redirectUrl)

    if (parsed.protocol !== 'https:') {
      return false
    }

    if (parsed.username || parsed.password) {
      return false
    }

    return parsed.hostname === 'accounts.google.com'
  } catch {
    return false
  }
}

export const getGoogleCalendarConnectErrorMessage = (err: unknown): string => {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status
    if (status === 403) {
      return 'Please sign in before linking Google Calendar.'
    }
    if (status === 503) {
      return 'Google Calendar linking is not configured on this server.'
    }
    const apiMessage = get(err.response?.data, 'message') ?? get(err.response?.data, 'errors[0].message')
    if (typeof apiMessage === 'string' && apiMessage.trim()) {
      return apiMessage
    }
  }

  return 'Failed to start Google Calendar connection. Please try again.'
}
