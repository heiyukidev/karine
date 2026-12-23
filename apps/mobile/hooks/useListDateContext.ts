import { useMemo } from 'react'
import { getUserTimezone } from '@karine/datetime'
import { computeDateContext, type DateContext } from '@karine/task-logic/pipeline'

const MINUTE_MS = 60_000

export function useListDateContext(): DateContext {
  const timezone = getUserTimezone()
  const minuteBucket = Math.floor(Date.now() / MINUTE_MS)
  return useMemo(() => computeDateContext({ nowMs: minuteBucket * MINUTE_MS, timezone }), [timezone, minuteBucket])
}
