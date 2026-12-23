// @vitest-environment jsdom

import { effectScope, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useNextUp } from './useNextUp'

const { state, markAsCompleted } = vi.hoisted(() => ({
  state: { tasks: [] as Array<Record<string, unknown>>, useTasksArgs: [] as unknown[] },
  markAsCompleted: vi.fn(async (_taskId: string) => undefined as unknown),
}))

vi.mock('@/hooks/task.hooks', async () => {
  const { ref } = await import('vue')
  return {
    useTasks: (...args: unknown[]) => {
      state.useTasksArgs = args
      return { tasks: ref(state.tasks) }
    },
    useMarkTaskAsCompleted: () => ({ mutateAsync: markAsCompleted }),
  }
})

vi.mock('@/hooks/team.hooks', async () => {
  const { ref } = await import('vue')
  return {
    useTeams: () => ({
      teams: ref([
        { _id: 'inbox', isDeletable: false },
        { _id: 'movies', kind: 'collection', isDeletable: true },
      ]),
    }),
  }
})

vi.mock('@/hooks/me.hooks', async () => {
  const { ref } = await import('vue')
  return { useMe: () => ref({ _id: 'me' }) }
})

const task = (id: string, priority: string, teamId = 'inbox') => ({
  _id: id,
  title: `Task ${id}`,
  status: 'active',
  ownerId: 'me',
  teamId,
  priority,
  createdAt: 1,
})

const mountNextUp = () => {
  const scope = effectScope()
  const result = scope.run(() => useNextUp('org-1'))!
  return { ...result, stop: () => scope.stop() }
}

describe('useNextUp', () => {
  beforeEach(() => {
    state.tasks = [task('high', 'High'), task('low', 'Low'), task('movie', 'High', 'movies')]
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('reads every open Task with no List filter and picks the most urgent outside Collections', () => {
    const { nextUp, stop } = mountNextUp()
    expect(nextUp.value?.task._id).toBe('high')
    const extraParams = state.useTasksArgs[2] as { value: Record<string, unknown> }
    expect(extraParams.value).toMatchObject({ status: 'active', skipDueDateFilter: true, priorities: undefined })
    stop()
  })

  it('advances to the next pick as soon as Done is pressed', async () => {
    const { nextUp, complete, stop } = mountNextUp()
    const pending = complete('high')
    await nextTick()
    expect(nextUp.value?.task._id).toBe('low')
    await pending
    expect(markAsCompleted).toHaveBeenCalledWith('high')
    stop()
  })

  it('brings the Task back when the complete write fails', async () => {
    markAsCompleted.mockRejectedValueOnce(new Error('nope'))
    const { nextUp, complete, stop } = mountNextUp()
    await complete('high')
    expect(nextUp.value?.task._id).toBe('high')
    stop()
  })
})
