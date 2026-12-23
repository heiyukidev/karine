import { computed, ref, onScopeDispose, watch, toValue, type MaybeRef, type Ref, type ComputedRef } from 'vue'
import { useConvexClient } from 'convex-vue'
import { isEqual, isObject, isUndefined, omit, omitBy } from 'lodash'
import { type FunctionReference, type FunctionArgs, type FunctionReturnType, getFunctionName } from 'convex/server'
import { isConvexAuthenticated } from '@/hooks/useConvexAuth'

const toQueryArgs = (args: unknown): Record<string, unknown> => {
  if (!isObject(args) || Array.isArray(args)) return {}
  return omitBy(args as Record<string, unknown>, isUndefined)
}

export function useReactiveConvexQuery<Query extends FunctionReference<'query'>, TResult = FunctionReturnType<Query>>(
  query: Query,
  /** `'skip'` holds the query off until the args are known, as in Convex's own `useQuery`. */
  args: MaybeRef<FunctionArgs<Query> | 'skip'> | ComputedRef<FunctionArgs<Query> | 'skip'>,
  options?: {
    enabled?: MaybeRef<boolean> | ComputedRef<boolean>
    /** Unauthenticated queries (public Task / List links). Default waits for Convex auth. */
    public?: boolean
    transform?: (data: FunctionReturnType<Query>) => TResult
    onError?: (error: Error) => void
  },
) {
  const convexClient = useConvexClient()
  const data = ref<TResult | undefined>(undefined) as Ref<TResult | undefined>
  const error = ref<Error | null>(null)
  const hasResolved = ref(false)
  const requiresAuth = options?.public !== true
  const callerEnabled = computed(() => toValue(options?.enabled) ?? true)
  const isSkipped = computed(() => toValue(args) === 'skip')
  const isEnabled = computed(
    () => callerEnabled.value && !isSkipped.value && (!requiresAuth || isConvexAuthenticated.value),
  )
  const isPending = computed(() => {
    if (error.value !== null) return false
    if (!isEnabled.value) {
      return requiresAuth && callerEnabled.value && !isSkipped.value && !isConvexAuthenticated.value
    }
    return !hasResolved.value
  })

  let cancelSubscription: (() => void) | undefined
  let subscribedArgs: Record<string, unknown> | undefined

  const subscribe = () => {
    cancelSubscription?.()
    cancelSubscription = undefined
    error.value = null

    if (!isEnabled.value) {
      hasResolved.value = false
      subscribedArgs = undefined
      data.value = undefined
      return
    }

    const resolvedArgs = toQueryArgs(toValue(args)) as FunctionArgs<Query>
    // A tick of the query clock (`asOfMs`, see useQueryAsOfMs) keeps showing the last answer until the next one.
    const isClockTick =
      hasResolved.value &&
      subscribedArgs !== undefined &&
      subscribedArgs.asOfMs !== resolvedArgs.asOfMs &&
      isEqual(omit(subscribedArgs, 'asOfMs'), omit(resolvedArgs, 'asOfMs'))
    if (!isClockTick) hasResolved.value = false
    subscribedArgs = resolvedArgs

    const cachedValue = convexClient.client.localQueryResult(getFunctionName(query), resolvedArgs)
    if (cachedValue !== undefined) {
      // The local cache is keyed by this query's name and args, so a hit holds this query's result.
      const cached = cachedValue as FunctionReturnType<Query>
      try {
        data.value = options?.transform ? options.transform(cached) : cached
        hasResolved.value = true
      } catch (e) {
        error.value = e as Error
        options?.onError?.(e as Error)
      }
    }

    cancelSubscription = convexClient.onUpdate(
      query,
      resolvedArgs,
      (result: FunctionReturnType<Query>) => {
        try {
          data.value = options?.transform ? options.transform(result) : result
          hasResolved.value = true
          error.value = null
        } catch (e) {
          error.value = e as Error
          options?.onError?.(e as Error)
        }
      },
      (err: Error) => {
        error.value = err
        options?.onError?.(err)
      },
    )
  }

  watch([() => toValue(args), isEnabled], subscribe, {
    immediate: true,
  })

  onScopeDispose(() => cancelSubscription?.())

  /** Runs the query again, e.g. a Retry after `error`. */
  const retry = () => subscribe()

  return { data, error, isPending, retry }
}
