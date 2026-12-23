import type { RefusalFeed } from '@karine/device-copy'
import { useEffect, useState, useSyncExternalStore } from 'react'

import { getRefusalRouting } from '@/logic/deviceCopy.expo'
import type { ReviewRefusalMatch, ReviewStackRefusals, ReviewStackRefusalsSnapshot } from '@/logic/refusalRouting'

const CLOSED: ReviewStackRefusalsSnapshot = { returnedTargetIds: [], freshTargetIds: [] }
const noSubscribe = () => () => undefined
const closedSnapshot = () => CLOSED
const noDismiss = () => undefined

/**
 * A Review stack's refusals while it is mounted: the refusals `match` names show under its cards
 * instead of the app-wide Alert, and leaving claims them. Pass a stable `match`.
 */
export function useReviewRefusals(
  feed: RefusalFeed,
  match: ReviewRefusalMatch,
): ReviewStackRefusalsSnapshot & { dismiss: ReviewStackRefusals['dismiss'] } {
  const [stack, setStack] = useState<ReviewStackRefusals | null>(null)
  useEffect(() => {
    const opened = getRefusalRouting().review(feed).open(match)
    setStack(opened)
    return () => {
      opened.close()
      setStack(null)
    }
  }, [feed, match])
  const snapshot = useSyncExternalStore(
    stack?.subscribe ?? noSubscribe,
    stack?.snapshot ?? closedSnapshot,
    stack?.snapshot ?? closedSnapshot,
  )
  return { ...snapshot, dismiss: stack?.dismiss ?? noDismiss }
}
