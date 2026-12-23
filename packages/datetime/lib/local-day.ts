import { addLocalDays, startOfLocalDay } from './index'

/**
 * Watches for the user's local day to turn over, and calls `onDayStart` with the new day's start when it does. It checks
 * at local midnight and on every `subscribeWake` signal: a timer in a hidden tab or a backgrounded app is held back and
 * can fire long after midnight, so a caller wakes it when its screen comes back into view. Returns the unsubscribe.
 */
export function watchLocalDay(args: {
  timezone: string
  onDayStart: (dayStartMs: number) => void
  subscribeWake: (wake: () => void) => () => void
}): () => void {
  const { timezone, onDayStart, subscribeWake } = args
  let dayStartMs = startOfLocalDay(Date.now(), timezone)
  let timer: ReturnType<typeof setTimeout> | undefined

  const scheduleMidnight = (nowMs: number) => {
    clearTimeout(timer)
    timer = setTimeout(check, addLocalDays(nowMs, 1, timezone) - nowMs)
  }
  const check = () => {
    const nowMs = Date.now()
    const nextDayStartMs = startOfLocalDay(nowMs, timezone)
    scheduleMidnight(nowMs)
    if (nextDayStartMs === dayStartMs) return
    dayStartMs = nextDayStartMs
    onDayStart(dayStartMs)
  }

  scheduleMidnight(Date.now())
  const unsubscribeWake = subscribeWake(check)
  return () => {
    clearTimeout(timer)
    unsubscribeWake()
  }
}
