import { ConvexHttpClient } from 'convex/browser'
import { api } from '@convex/api'
import type { ReviewCompletionOutcome, ReviewKind } from '@karine/types/catch-up'

export type ReviewUnloadPorts = {
  convexUrl: string
  /** The Convex-audience Clerk token, or null when signed out. */
  getToken: () => Promise<string | null>
  fetch: typeof fetch
}

/**
 * Records a Review completion while the tab closes or reloads. The websocket client may not
 * flush during unload, so this goes through Convex's HTTP mutation endpoint as a keepalive
 * request, which the browser finishes after the page is gone.
 */
export async function completeReviewOnUnload(
  ports: ReviewUnloadPorts,
  args: { kind: ReviewKind; outcome: ReviewCompletionOutcome },
): Promise<void> {
  const token = await ports.getToken()
  if (!token) return
  const client = new ConvexHttpClient(ports.convexUrl, {
    logger: false,
    fetch: (input, init) => ports.fetch(input, { ...init, keepalive: true }),
  })
  client.setAuth(token)
  await client.mutation(api.review.completeReviewForCurrentUser, args, { skipQueue: true })
}
