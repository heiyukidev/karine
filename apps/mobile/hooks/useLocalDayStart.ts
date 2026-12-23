import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { getUserTimezone, startOfLocalDay } from '@karine/datetime'
import { watchLocalDay } from '@karine/datetime/local-day'

const subscribeForeground = (wake: () => void): (() => void) => {
  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') wake()
  })
  return () => subscription.remove()
}

/** The start of the user's local day. It turns over at local midnight, or when the app comes back to the foreground. */
export function useLocalDayStart(): number {
  const timezone = getUserTimezone()
  const [dayStartMs, setDayStartMs] = useState(() => startOfLocalDay(Date.now(), timezone))

  useEffect(() => {
    setDayStartMs(startOfLocalDay(Date.now(), timezone))
    return watchLocalDay({ timezone, onDayStart: setDayStartMs, subscribeWake: subscribeForeground })
  }, [timezone])

  return dayStartMs
}
