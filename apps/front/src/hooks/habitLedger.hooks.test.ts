import { effectScope, nextTick, ref, toValue, type Ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useHabitLedger } from './habitLedger.hooks'

const { query } = vi.hoisted(() => ({
  query: { data: null as unknown as Ref<Array<{ periodEndMs: number }>>, args: null as unknown },
}))

vi.mock('@/hooks/useReactiveConvexQuery', () => ({
  useReactiveConvexQuery: (_ref: unknown, args: unknown) => {
    query.args = args
    return { data: query.data, isPending: ref(false) }
  },
}))

vi.mock('convex-vue', () => ({ useConvexMutation: () => ({ mutate: vi.fn() }) }))
vi.mock('@/lib/toast', () => ({ notify: vi.fn() }))
vi.mock('@convex/api', () => ({ api: { habitLedger: {} } }))

const asOfArg = () => (toValue(query.args as Ref<{ asOfMs: number }>) as { asOfMs: number }).asOfMs

afterEach(() => {
  vi.useRealTimers()
})

describe('A subscribed ledger crosses a period end', () => {
  it('re-queries once the earliest period has ended, not before', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
    query.data = ref([{ periodEndMs: 60_000 }, { periodEndMs: 5_000 }])
    const scope = effectScope()
    scope.run(() => useHabitLedger('org-1'))
    expect(asOfArg()).toBe(0)

    vi.advanceTimersByTime(4_000)
    await nextTick()
    expect(asOfArg()).toBe(0)

    vi.advanceTimersByTime(1)
    await nextTick()
    expect(asOfArg()).toBe(5_001)
    scope.stop()
  })

  it('moves on with the quarter-hour query clock between period ends', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(14 * 60_000)
    query.data = ref([{ periodEndMs: 24 * 60 * 60_000 }])
    const scope = effectScope()
    scope.run(() => useHabitLedger('org-1'))
    expect(asOfArg()).toBe(0)

    vi.advanceTimersByTime(60_000)
    await nextTick()
    expect(asOfArg()).toBe(15 * 60_000)
    scope.stop()
  })
})
