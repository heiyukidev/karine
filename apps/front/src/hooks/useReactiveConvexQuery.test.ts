import { effectScope, nextTick, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { makeFunctionReference } from 'convex/server'
import { useReactiveConvexQuery } from './useReactiveConvexQuery'

const client = vi.hoisted(() => ({
  onUpdate: vi.fn((_query: unknown, _args: unknown, _onResult: unknown) => () => undefined),
  localQueryResult: vi.fn((_name: string, _args: unknown) => undefined),
}))

vi.mock('convex-vue', () => ({
  useConvexClient: () => ({ onUpdate: client.onUpdate, client: { localQueryResult: client.localQueryResult } }),
}))
vi.mock('@/hooks/useConvexAuth', async () => {
  const { ref: vueRef } = await import('vue')
  return { isConvexAuthenticated: vueRef(true) }
})

const getUnarchiveScope = makeFunctionReference<'query', { taskId: string }, { scope: string } | null>(
  'tasks:getUnarchiveScopeForCurrentUser',
)

describe('A query held off with skip', () => {
  it('does not subscribe or wait while skipped, then subscribes once its args are known', async () => {
    const args = ref<{ taskId: string } | 'skip'>('skip')
    const scope = effectScope()
    const result = scope.run(() => useReactiveConvexQuery(getUnarchiveScope, args))

    expect(client.onUpdate).not.toHaveBeenCalled()
    expect(result?.isPending.value).toBe(false)

    args.value = { taskId: 'task_1' }
    await nextTick()

    expect(client.onUpdate).toHaveBeenCalledTimes(1)
    expect(client.onUpdate.mock.calls[0]?.[1]).toEqual({ taskId: 'task_1' })
    expect(result?.isPending.value).toBe(true)
    scope.stop()
  })
})

const listTasks = makeFunctionReference<'query', { orgId: string; asOfMs: number }, string[]>(
  'tasks:listForCurrentUser',
)

describe('A query on the query clock', () => {
  const answer = (titles: string[]) => {
    const onResult = client.onUpdate.mock.calls.at(-1)?.[2] as (result: string[]) => void
    onResult(titles)
  }

  it('keeps showing its answer while a clock tick runs it again, and waits again on new args', async () => {
    client.onUpdate.mockClear()
    const args = ref({ orgId: 'org_1', asOfMs: 0 })
    const scope = effectScope()
    const result = scope.run(() => useReactiveConvexQuery(listTasks, args))
    answer(['Milk'])
    expect(result?.isPending.value).toBe(false)

    args.value = { orgId: 'org_1', asOfMs: 900_000 }
    await nextTick()
    expect(client.onUpdate).toHaveBeenCalledTimes(2)
    expect(result?.isPending.value).toBe(false)
    expect(result?.data.value).toEqual(['Milk'])

    args.value = { orgId: 'org_2', asOfMs: 900_000 }
    await nextTick()
    expect(result?.isPending.value).toBe(true)
    scope.stop()
  })
})
