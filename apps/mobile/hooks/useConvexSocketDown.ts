import { useConvex } from 'convex/react'
import { useEffect, useState } from 'react'

/** True once the Convex socket is down after a failed or dropped connection. */
export const useConvexSocketDown = (): boolean => {
  const client = useConvex()
  const [down, setDown] = useState(() => {
    const state = client.connectionState()
    return !state.isWebSocketConnected && (state.connectionRetries > 0 || state.hasEverConnected)
  })

  useEffect(() => {
    return client.subscribeToConnectionState((state) => {
      setDown(!state.isWebSocketConnected && (state.connectionRetries > 0 || state.hasEverConnected))
    })
  }, [client])

  return down
}
