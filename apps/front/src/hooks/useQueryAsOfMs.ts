import { computed, onScopeDispose, ref, watch, type ComputedRef } from 'vue'
import { useDocumentVisibility } from '@vueuse/core'
import { flooredQueryAsOfMs } from '@karine/datetime/query-as-of'

/**
 * The `asOfMs` a time-bound Convex query answers as of: now, floored to the quarter hour. A tab coming back into
 * view reads the clock at once, since a sleeping laptop holds back the minute tick.
 */
export const useQueryAsOfMs = (): ComputedRef<number> => {
  const nowMs = ref(Date.now())
  const tick = () => {
    nowMs.value = Date.now()
  }
  const timer = setInterval(tick, 60_000)
  onScopeDispose(() => clearInterval(timer))
  watch(useDocumentVisibility(), (visibility) => {
    if (visibility === 'visible') tick()
  })
  return computed(() => flooredQueryAsOfMs(nowMs.value))
}
