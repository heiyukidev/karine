import { omit } from 'lodash'
import { computed, getCurrentScope, onScopeDispose, ref, type ComputedRef } from 'vue'
import { getUserTimezone, startOfLocalDay } from '@karine/datetime'
import { watchLocalDay } from '@karine/datetime/local-day'
import { computeDateContext, type DateContext } from '@karine/task-logic/pipeline'

/** The day bounds of a Date context, without its `nowMs`: they hold all day, while now moves on. */
export type LocalDay = Omit<DateContext, 'nowMs'>

const subscribeTabShown = (wake: () => void): (() => void) => {
  if (typeof document === 'undefined') return () => {}
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') wake()
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  return () => document.removeEventListener('visibilitychange', onVisibilityChange)
}

/** The user's local day as Today, Tomorrow and Next 7 days bounds. It turns over at local midnight, or when the tab is shown again. */
export const useLocalDay = (): ComputedRef<LocalDay> => {
  const timezone = getUserTimezone()
  const todayStartMs = ref(startOfLocalDay(Date.now(), timezone))
  const stop = watchLocalDay({
    timezone,
    onDayStart: (dayStartMs) => {
      todayStartMs.value = dayStartMs
    },
    subscribeWake: subscribeTabShown,
  })
  if (getCurrentScope()) onScopeDispose(stop)

  return computed(() => omit(computeDateContext({ nowMs: todayStartMs.value, timezone }), 'nowMs'))
}
