import posthog from 'posthog-js'

const posthogKey = import.meta.env.VITE_POSTHOG_KEY
let posthogInitialized = false

const ensurePostHogInit = () => {
  if (!posthogKey || posthogInitialized) {
    return
  }
  posthogInitialized = true
  posthog.init(posthogKey, {
    defaults: '2026-01-30',
    api_host: 'https://eu.i.posthog.com',
    ui_host: 'https://eu.posthog.com',
    person_profiles: 'identified_only',
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_session_recording: true,
  })
}

const isPostHogEnabled = () => Boolean(posthogKey)

export function usePostHog() {
  ensurePostHogInit()
  return { posthog }
}

export const identifyUser = (
  convexUserId: string,
  properties: { email?: string; firstName?: string; lastName?: string },
) => {
  if (!isPostHogEnabled()) {
    return
  }
  ensurePostHogInit()
  const name = [properties.firstName, properties.lastName].filter(Boolean).join(' ').trim() || undefined
  posthog.identify(convexUserId, {
    ...(properties.email ? { email: properties.email } : {}),
    ...(name ? { name } : {}),
  })
}

export const resetPostHogUser = () => {
  if (!isPostHogEnabled()) {
    return
  }
  ensurePostHogInit()
  posthog.reset()
}
