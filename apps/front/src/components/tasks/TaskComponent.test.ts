// @vitest-environment jsdom

import { computed } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { assign } from 'lodash'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FUTURE_SLOT_NOTICE } from '@karine/task-logic/edit'
import { TaskStatus } from '@karine/types'
import type { TaskView } from '@/types/Task'
import { TASK_LIST_HOTKEYS_KEY } from '@/composables/useTaskListHotkeys'
import TaskComponent from './TaskComponent.vue'

const { complete, notify } = vi.hoisted(() => ({
  complete: vi.fn(async () => {}),
  notify: vi.fn(),
}))

vi.mock('vue-router', () => ({
  useRoute: () => ({ name: 'next-7-days', params: { orgId: 'org-1' } }),
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@/lib/toast', () => ({ notify }))
vi.mock('@/hooks/task.hooks', () => ({
  useMarkTaskAsCompleted: () => ({ mutateAsync: complete }),
  useMarkTaskAsUncompleted: () => ({ mutateAsync: vi.fn(async () => {}) }),
  useUpdateTask: () => vi.fn(async () => {}),
}))
vi.mock('@/hooks/tag.hooks', async () => {
  const { ref } = await import('vue')
  return { useTags: () => ({ data: ref([]), isPending: ref(false), error: ref(null) }) }
})
vi.mock('@/hooks/team.hooks', async () => {
  const { ref } = await import('vue')
  return { useTeams: () => ({ teams: ref([]) }) }
})
vi.mock('@/hooks/me.hooks', async () => {
  const { ref } = await import('vue')
  return { useMe: () => ref({ _id: 'owner-1' }) }
})

const DAY_MS = 86_400_000

const slot = (dueTime: number, overrides: Record<string, unknown> = {}) =>
  assign(
    {
      _id: 'root::slot',
      id: 'root::slot',
      ownerId: 'owner-1',
      teamId: 'team-1',
      title: 'Water the plants',
      status: TaskStatus.active,
      dueTime,
      tracking: { trackingIntervals: [{ startAt: Date.now() - 30 * DAY_MS }] },
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
    },
    overrides,
  ) as unknown as TaskView

const mountRow = (task: TaskView) => {
  const registerRow = vi.fn(() => () => {})
  const wrapper = mount(TaskComponent, {
    props: { task },
    global: {
      provide: {
        [TASK_LIST_HOTKEYS_KEY as symbol]: {
          focusedTaskId: computed(() => null),
          setFocusedTaskId: vi.fn(),
          registerRow,
        },
      },
      stubs: { DueScheduleOverlay: true, TagComponent: true },
    },
  })
  return { wrapper, checkbox: wrapper.get('[role="checkbox"]'), registerRow }
}

const hotkeyToggle = (registerRow: ReturnType<typeof mountRow>['registerRow']) =>
  (registerRow.mock.calls[0] as unknown as [string, { toggleComplete: () => void }])[1].toggleComplete

describe('TaskComponent tick on a Slot', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('refuses a tick on a tracked Slot whose window has not started', async () => {
    const { checkbox } = mountRow(slot(Date.now() + 3 * DAY_MS))

    await checkbox.trigger('click')
    await flushPromises()

    expect(complete).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith({ text: FUTURE_SLOT_NOTICE })
    expect(checkbox.attributes('aria-checked')).toBe('false')
  })

  it('refuses the x hotkey on the same Slot', async () => {
    const { registerRow } = mountRow(slot(Date.now() + 3 * DAY_MS))

    hotkeyToggle(registerRow)()
    await flushPromises()

    expect(complete).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith({ text: FUTURE_SLOT_NOTICE })
  })

  it('dims the checkbox and names why', () => {
    const { checkbox } = mountRow(slot(Date.now() + 3 * DAY_MS))

    expect(checkbox.classes()).toContain('opacity-40')
    expect(checkbox.attributes('title')).toBe(FUTURE_SLOT_NOTICE)
  })

  it('completes a Slot whose window has started', async () => {
    const { checkbox } = mountRow(slot(Date.now()))

    expect(checkbox.classes()).not.toContain('opacity-40')
    await checkbox.trigger('click')
    await flushPromises()

    expect(complete).toHaveBeenCalledWith('root::slot')
    expect(notify).not.toHaveBeenCalled()
  })

  it('still completes a future Slot of a Series with no tracking, which the server accepts', async () => {
    const { checkbox } = mountRow(slot(Date.now() + 3 * DAY_MS, { tracking: undefined }))

    await checkbox.trigger('click')
    await flushPromises()

    expect(complete).toHaveBeenCalledWith('root::slot')
  })
})
