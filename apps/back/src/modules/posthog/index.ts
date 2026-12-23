import { PostHog } from 'posthog-node'
import { __posthog_api_key__, __posthog_host__ } from '../../constants'

const posthog = __posthog_api_key__ ? new PostHog(__posthog_api_key__, { host: __posthog_host__ }) : null

const identifiedUsers = new Set<string>()

export const identifyUser = (
  distinctId: string,
  properties: { email?: string; firstName?: string; lastName?: string },
) => {
  if (!posthog) return
  if (identifiedUsers.has(distinctId)) return
  const name = [properties.firstName, properties.lastName].filter(Boolean).join(' ').trim() || undefined
  posthog.identify({
    distinctId,
    properties: {
      ...(properties.email ? { email: properties.email } : {}),
      ...(name ? { name } : {}),
    },
  })
  identifiedUsers.add(distinctId)
}

export const captureDomainEvent = (
  distinctId: string,
  event: string,
  properties?: Record<string, string | number | boolean>,
) => {
  if (!posthog) return
  posthog.capture({
    distinctId,
    event,
    properties: properties ?? {},
  })
}

export const shutdownPosthog = async () => {
  if (!posthog) return
  await posthog.shutdown()
}
