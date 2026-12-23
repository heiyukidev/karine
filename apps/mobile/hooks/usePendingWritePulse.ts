import { useEffect } from 'react'
import { AppState, type AppStateStatus } from 'react-native'

import { useLiveCaller } from '@/hooks/liveLoad'
import { getDeviceCopy, getRefusalRouting } from '@/logic/deviceCopy.expo'
import { REFUSED_WRITE_ALERT_MESSAGE, REFUSED_WRITE_ALERT_TITLE } from '@/logic/refusalRouting'
import { presentAlert } from '@/logic/rnPresent'

/**
 * Holds the drain for `userId` while the app is awake and Convex answers for that User: signed out, every
 * send is answered "Not authenticated", and as another User it would send this User's writes under theirs.
 * Alerts once per Refused write in any of the User's orgs, when it is refused.
 */
export function usePendingWritePulse(args: { userId: string }): void {
  const { userId } = args
  const caller = useLiveCaller()

  useEffect(() => {
    if (userId === '') return
    return getRefusalRouting().alert({
      feed: getDeviceCopy().refusals(userId),
      alert: () => presentAlert(REFUSED_WRITE_ALERT_TITLE, REFUSED_WRITE_ALERT_MESSAGE),
    })
  }, [userId])

  useEffect(() => {
    if (userId === '') return
    let release: (() => void) | null = null
    const syncHold = (state: AppStateStatus) => {
      const awake = state === 'active' && caller === userId
      if (awake && !release) release = getDeviceCopy().hold(userId).release
      if (!awake && release) {
        release()
        release = null
      }
    }

    syncHold(AppState.currentState)
    const subscription = AppState.addEventListener('change', syncHold)
    return () => {
      subscription.remove()
      release?.()
      release = null
    }
  }, [caller, userId])
}
