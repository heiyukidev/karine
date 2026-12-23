import { describe, expect, it, vi } from 'vitest'
import { map } from 'lodash'

import { deletePostHogPersonByDistinctId, revokeGoogleGrant } from './accountDeletionExternal'

type Answer = { status: number; body?: unknown }

/** A fetch that answers in order and records each call's URL and init. */
const scriptedFetch = (answers: Answer[]) => {
  const queue = [...answers]
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => {
    const answer = queue.shift() ?? { status: 500 }
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status })
  })
  return fetcher
}

const urls = (fetcher: ReturnType<typeof scriptedFetch>) => map(fetcher.mock.calls, (call) => call[0])

const client = { id: 'client-id', secret: 'client-secret' }
const notInUse = async () => false

describe('revokeGoogleGrant', () => {
  it('stops each channel with a fresh access token, then revokes the grant', async () => {
    const fetcher = scriptedFetch([
      { status: 200, body: { access_token: 'access-1' } },
      { status: 204 },
      { status: 204 },
      { status: 200 },
    ])
    const outcome = await revokeGoogleGrant(fetcher as never, {
      refreshToken: 'refresh-1',
      email: 'me@gmail.com',
      channels: [
        { id: 'ch-1', resourceId: 'res-1' },
        { id: 'ch-2', resourceId: 'res-2' },
      ],
      client,
      isEmailInUse: notInUse,
    })

    expect(outcome).toEqual({ channelsStopped: 2, revoked: 'revoked' })
    expect(urls(fetcher)).toEqual([
      'https://oauth2.googleapis.com/token',
      'https://www.googleapis.com/calendar/v3/channels/stop',
      'https://www.googleapis.com/calendar/v3/channels/stop',
      'https://oauth2.googleapis.com/revoke',
    ])
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({
      headers: expect.objectContaining({ Authorization: 'Bearer access-1' }),
      body: JSON.stringify({ id: 'ch-1', resourceId: 'res-1' }),
    })
    expect(String(fetcher.mock.calls[3]?.[1]?.body)).toBe('token=refresh-1')
  })

  it('keeps the grant when another Karine user connected the same Google account', async () => {
    const fetcher = scriptedFetch([])
    const outcome = await revokeGoogleGrant(fetcher as never, {
      refreshToken: 'refresh-1',
      email: 'shared@gmail.com',
      channels: [],
      client,
      isEmailInUse: async (email) => email === 'shared@gmail.com',
    })
    expect(outcome).toEqual({ channelsStopped: 0, revoked: 'skipped_shared' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('keeps the grant when the Google account is unknown', async () => {
    const fetcher = scriptedFetch([])
    const outcome = await revokeGoogleGrant(fetcher as never, {
      refreshToken: 'refresh-1',
      email: undefined,
      channels: [],
      client,
      isEmailInUse: notInUse,
    })
    expect(outcome.revoked).toBe('skipped_unknown_account')
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('still revokes when the token no longer refreshes, and accepts an already revoked grant', async () => {
    const fetcher = scriptedFetch([{ status: 400, body: { error: 'invalid_grant' } }, { status: 400 }])
    const outcome = await revokeGoogleGrant(fetcher as never, {
      refreshToken: 'refresh-1',
      email: 'me@gmail.com',
      channels: [{ id: 'ch-1', resourceId: 'res-1' }],
      client,
      isEmailInUse: notInUse,
    })
    expect(outcome).toEqual({ channelsStopped: 0, revoked: 'already_invalid' })
    expect(urls(fetcher)).toEqual(['https://oauth2.googleapis.com/token', 'https://oauth2.googleapis.com/revoke'])
  })

  it('throws when Google fails the revoke', async () => {
    const fetcher = scriptedFetch([{ status: 503 }])
    await expect(
      revokeGoogleGrant(fetcher as never, {
        refreshToken: 'refresh-1',
        email: 'me@gmail.com',
        channels: [],
        client: null,
        isEmailInUse: notInUse,
      }),
    ).rejects.toThrow('Google revoke failed: 503')
  })
})

describe('deletePostHogPersonByDistinctId', () => {
  const config = { host: 'https://eu.posthog.com/', projectId: '123', personalApiKey: 'phx_key' }

  it('finds the person by distinct id and deletes them with their events', async () => {
    const fetcher = scriptedFetch([{ status: 200, body: { results: [{ id: 'person-uuid' }] } }, { status: 204 }])
    expect(await deletePostHogPersonByDistinctId(fetcher as never, config, 'user_1')).toBe('deleted')
    expect(urls(fetcher)).toEqual([
      'https://eu.posthog.com/api/projects/123/persons/?distinct_id=user_1',
      'https://eu.posthog.com/api/projects/123/persons/person-uuid/?delete_events=true',
    ])
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({
      method: 'DELETE',
      headers: { Authorization: 'Bearer phx_key' },
    })
  })

  it('answers not_found when PostHog never saw the user', async () => {
    const fetcher = scriptedFetch([{ status: 200, body: { results: [] } }])
    expect(await deletePostHogPersonByDistinctId(fetcher as never, config, 'user_1')).toBe('not_found')
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('throws on a failed lookup so the caller retries', async () => {
    const fetcher = scriptedFetch([{ status: 401 }])
    await expect(deletePostHogPersonByDistinctId(fetcher as never, config, 'user_1')).rejects.toThrow('401')
  })
})
