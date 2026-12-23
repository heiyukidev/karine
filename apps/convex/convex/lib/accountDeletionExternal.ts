import { get } from 'lodash'

/**
 * Calls to outside services that account deletion makes once the rows are gone
 * (ADR-0015). Each takes `fetch` so tests can answer for the service.
 */

type Fetch = typeof fetch

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
const GOOGLE_CHANNEL_STOP_URL = 'https://www.googleapis.com/calendar/v3/channels/stop'

export type GoogleChannel = { id: string; resourceId: string }

export type GoogleRevokeOutcome = {
  channelsStopped: number
  revoked: 'revoked' | 'already_invalid' | 'skipped_shared' | 'skipped_unknown_account'
}

/**
 * Stops the push channels, then revokes the grant. Google keeps one grant per Google
 * account and OAuth client, so when another Karine user has connected the same Google
 * account (`isEmailInUse`), or the account is unknown, the grant stays and only our
 * copy of the token is gone. A channel that cannot be stopped expires on its own
 * within a week; its notifications then find no Calendar.
 */
export const revokeGoogleGrant = async (
  fetcher: Fetch,
  {
    refreshToken,
    email,
    channels,
    client,
    isEmailInUse,
  }: {
    refreshToken: string
    email: string | undefined
    channels: GoogleChannel[]
    client: { id: string; secret: string } | null
    isEmailInUse: (email: string) => Promise<boolean>
  },
): Promise<GoogleRevokeOutcome> => {
  let channelsStopped = 0
  if (channels.length > 0 && client) {
    const tokenResponse = await fetcher(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: client.id,
        client_secret: client.secret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }).toString(),
    })
    const accessToken = tokenResponse.ok ? get(await tokenResponse.json().catch(() => null), 'access_token') : undefined
    if (typeof accessToken === 'string') {
      for (const channel of channels) {
        const stop = await fetcher(GOOGLE_CHANNEL_STOP_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(channel),
        })
        if (stop.ok) channelsStopped += 1
      }
    }
  }

  if (!email) {
    return { channelsStopped, revoked: 'skipped_unknown_account' }
  }
  if (await isEmailInUse(email)) {
    return { channelsStopped, revoked: 'skipped_shared' }
  }
  const revoke = await fetcher(GOOGLE_REVOKE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: refreshToken }).toString(),
  })
  if (revoke.ok) {
    return { channelsStopped, revoked: 'revoked' }
  }
  // 400 invalid_token: the user already revoked access in their Google account.
  if (revoke.status === 400) {
    return { channelsStopped, revoked: 'already_invalid' }
  }
  throw new Error(`Google revoke failed: ${revoke.status}`)
}

export type PostHogPersonsConfig = { host: string; projectId: string; personalApiKey: string }

/**
 * Deletes the PostHog person for this distinct id, with their events. Answers
 * `not_found` when PostHog never saw them (or they are already gone).
 */
export const deletePostHogPersonByDistinctId = async (
  fetcher: Fetch,
  config: PostHogPersonsConfig,
  distinctId: string,
): Promise<'deleted' | 'not_found'> => {
  const base = `${config.host.replace(/\/+$/, '')}/api/projects/${encodeURIComponent(config.projectId)}/persons`
  const headers = { Authorization: `Bearer ${config.personalApiKey}` }
  const lookup = await fetcher(`${base}/?${new URLSearchParams({ distinct_id: distinctId })}`, { headers })
  if (!lookup.ok) {
    throw new Error(`PostHog person lookup failed: ${lookup.status}`)
  }
  const personId = get(await lookup.json(), 'results[0].id')
  if (typeof personId !== 'string' && typeof personId !== 'number') {
    return 'not_found'
  }
  const removal = await fetcher(`${base}/${encodeURIComponent(String(personId))}/?delete_events=true`, {
    method: 'DELETE',
    headers,
  })
  if (removal.status === 404) {
    return 'not_found'
  }
  if (!removal.ok) {
    throw new Error(`PostHog person delete failed: ${removal.status}`)
  }
  return 'deleted'
}
