import type { ScopedDeviceCopy, WatchQuery, WatchValue, WriteResult } from '@karine/device-copy'
import { useGlobalSearchParams } from 'expo-router'
import { omit } from 'lodash'
import { useMemo, useSyncExternalStore } from 'react'

import { useDeviceUserId } from '@/hooks/auth'
import { getDeviceCopy } from '@/logic/deviceCopy.expo'
import { resolvedRouteParam } from '@/logic/routeParams'

/** The Device copy for one User in one org. */
export const useScopedDeviceCopy = (userId: string, orgId: string): ScopedDeviceCopy =>
  useMemo(() => getDeviceCopy().scope({ userId, orgId }), [orgId, userId])

/** The Device copy for the signed-in (or last) User in the org the route names. */
export const useOrgDeviceCopy = (): ScopedDeviceCopy => {
  const userId = useDeviceUserId()
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId: string }>()
  return useScopedDeviceCopy(userId, resolvedRouteParam(rawOrgId))
}

/**
 * Reads a watch and re-renders when the Device copy changes. One watch per query: the query is
 * keyed by value, and a server row passed as `live` by identity, as Convex keeps it until it changes.
 */
export function useDeviceCopyWatch<Q extends WatchQuery>(copy: ScopedDeviceCopy, query: Q): WatchValue<Q> {
  const live: unknown = 'live' in query ? query.live : undefined
  const key = JSON.stringify(omit(query, 'live'))
  const watch = useMemo(
    () => copy.watch({ ...JSON.parse(key), ...(live === undefined ? {} : { live }) } as Q),
    [copy, key, live],
  )
  return useSyncExternalStore(watch.subscribe, watch.get, watch.get)
}

const refusalMessage = (result: Extract<WriteResult, { ok: false }>): string =>
  result.message ?? `This change cannot be saved (${result.reason})`

/** Resolves once the Device copy holds the change, which the drain then sends. Rejects when it refuses. */
export const committed = async (result: WriteResult): Promise<void> => {
  if (!result.ok) throw new Error(refusalMessage(result))
}

/** A create's Create id, or null when there was nothing to create. Throws a refusal for the screen to show. */
export const createdId = (result: WriteResult): string | null => {
  if (result.ok) return result.id ?? null
  if (result.reason === 'idle') return null
  throw new Error(refusalMessage(result))
}
