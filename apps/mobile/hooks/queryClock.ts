import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useQuery, type OptionalRestArgsOrSkip } from 'convex/react'
import type { FunctionReference, FunctionReturnType } from 'convex/server'
import { flooredQueryAsOfMs } from '@karine/datetime/query-as-of'
import { holdQueryAnswer, type HeldAnswer } from '@/logic/heldAnswer'

/**
 * The `asOfMs` a time-bound Convex query answers as of: now, floored to the quarter hour. The app coming back to
 * the foreground reads the clock at once, since iOS holds back the minute tick while it is suspended.
 */
export const useQueryAsOfMs = (): number => {
  const [asOfMs, setAsOfMs] = useState(() => flooredQueryAsOfMs(Date.now()))
  useEffect(() => {
    const tick = () => setAsOfMs(flooredQueryAsOfMs(Date.now()))
    const timer = setInterval(tick, 60_000)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick()
    })
    return () => {
      clearInterval(timer)
      subscription.remove()
    }
  }, [])
  return asOfMs
}

/** Keeps the last answer for `key` until the re-subscription under the same key answers. */
export const useHeldAnswer = <T>(key: string, data: T | undefined): T | undefined => {
  const held = useRef<HeldAnswer<T> | undefined>(undefined)
  held.current = holdQueryAnswer(held.current, key, data)
  return held.current?.value
}

/**
 * `useQuery` on the query clock: sends `asOfMs` with `args`, and a tick of the clock keeps showing the last answer
 * until the next one.
 */
export const useClockQuery = <Query extends FunctionReference<'query', 'public', { asOfMs?: number }>>(
  query: Query,
  args: Omit<Query['_args'], 'asOfMs'> | 'skip',
): FunctionReturnType<Query> | undefined => {
  const asOfMs = useQueryAsOfMs()
  const clockArgs = args === 'skip' ? 'skip' : { ...args, asOfMs }
  const data = useQuery(query, ...([clockArgs] as OptionalRestArgsOrSkip<Query>))
  return useHeldAnswer(args === 'skip' ? 'skip' : JSON.stringify(args), data)
}
