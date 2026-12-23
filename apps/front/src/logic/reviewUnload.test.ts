import { describe, expect, it, vi } from 'vitest'
import { completeReviewOnUnload } from '@/logic/reviewUnload'

const CONVEX_URL = 'https://happy-animal-123.convex.cloud'

const okFetch = () =>
  vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ status: 'success', value: 'completion_1', logLines: [] }), { status: 200 }),
  )

describe('Review dismissal on tab close', () => {
  it('posts the completion as a keepalive request with the Convex token', async () => {
    const fetch = okFetch()
    await completeReviewOnUnload(
      { convexUrl: CONVEX_URL, getToken: async () => 'jwt_abc', fetch },
      { kind: 'closeOut', outcome: 'dismissed' },
    )

    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]!
    expect(String(url)).toBe(`${CONVEX_URL}/api/mutation`)
    expect(init?.keepalive).toBe(true)
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer jwt_abc')
    expect(JSON.parse(String(init?.body))).toMatchObject({
      path: 'review:completeReviewForCurrentUser',
      args: [{ kind: 'closeOut', outcome: 'dismissed' }],
    })
  })

  it('sends nothing when signed out', async () => {
    const fetch = okFetch()
    await completeReviewOnUnload(
      { convexUrl: CONVEX_URL, getToken: async () => null, fetch },
      { kind: 'weeklyReview', outcome: 'dismissed' },
    )
    expect(fetch).not.toHaveBeenCalled()
  })
})
