// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TaskHabitThread from './TaskHabitThread.vue'

const { state, writes } = vi.hoisted(() => ({
  state: {
    links: [] as unknown[],
    checks: [] as unknown[],
    habits: [] as unknown[],
  },
  writes: {
    link: vi.fn(),
    setCounting: vi.fn(),
    unlink: vi.fn(),
    undoCheck: vi.fn(),
  },
}))

vi.mock('@/hooks/useHabitLinks', async () => {
  const { ref } = await import('vue')
  return {
    useTaskHabitThread: () => ({ links: ref(state.links), checks: ref(state.checks), habits: ref(state.habits) }),
    useHabitLinkWrites: () => ({ ...writes, isPending: ref(false) }),
  }
})

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { orgId: 'org-1' } }),
}))

const AT = Date.UTC(2026, 9, 29, 16)
const gym = { _id: 'habit_gym', title: 'Gym', phase: 'active' }
const read = { _id: 'habit_read', title: 'Read', phase: 'active' }
const bagLink = (counting: boolean) => ({
  _id: 'link_bag',
  habitId: 'habit_gym',
  taskId: 'task_bag',
  counting,
  habitTitle: 'Gym',
  habitPhase: 'active',
  linkedAt: AT,
})

const mountThread = () => mount(TaskHabitThread, { props: { taskId: 'task_bag' } })

describe('Task edit shows the Habit link thread', () => {
  afterEach(() => {
    state.links = []
    state.checks = []
    state.habits = []
    vi.clearAllMocks()
  })

  it('links a Habit from the picker, and offers only Habits not yet linked', async () => {
    state.habits = [gym, read]
    state.links = [bagLink(false)]
    const wrapper = mountThread()

    const options = wrapper.findAll('select[name="link-habit"] option').map((option) => option.text())
    expect(options).toEqual(['+ Link a habit', 'Read'])

    await wrapper.find('select[name="link-habit"]').setValue('habit_read')
    await flushPromises()
    expect(writes.link).toHaveBeenCalledWith({ taskId: 'task_bag', habitId: 'habit_read' })
  })

  it('reads the link as not counting, then the Complete check over it once counting is on', async () => {
    state.habits = [gym]
    state.links = [bagLink(true)]
    state.checks = [{ _id: 'check_1', habitId: 'habit_gym', habitTitle: 'Gym', at: AT + 60_000 }]
    const wrapper = mountThread()

    const entries = wrapper.findAll('[data-entry]')
    expect(entries.map((entry) => entry.attributes('data-entry'))).toEqual(['check', 'link'])
    expect(entries[0]?.text()).toContain('Complete · Gym')
    expect(entries[0]?.text()).toContain('Counts')
    expect(entries[1]?.text()).toContain('Linked Gym')

    await entries[0]
      ?.findAll('button')
      .find((button) => button.text() === 'Undo')
      ?.trigger('click')
    expect(writes.undoCheck).toHaveBeenCalledWith({ habitId: 'habit_gym', checkId: 'check_1' })

    await entries[1]?.find('button[role="switch"]').trigger('click')
    expect(writes.setCounting).toHaveBeenCalledWith({ linkId: 'link_bag', counting: false })

    await entries[1]
      ?.findAll('button')
      .find((button) => button.text() === 'Unlink')
      ?.trigger('click')
    expect(writes.unlink).toHaveBeenCalledWith({ linkId: 'link_bag' })
  })

  it('a reversed check stays in the thread without Undo', () => {
    state.links = [bagLink(true)]
    state.checks = [
      { _id: 'check_1', habitId: 'habit_gym', habitTitle: 'Gym', at: AT + 60_000, reversedAt: AT + 120_000 },
    ]
    const wrapper = mountThread()

    const check = wrapper.find('[data-entry="check"]')
    expect(check.text()).toContain('Undone · does not count')
    expect(check.findAll('button')).toHaveLength(0)
  })

  it('shows nothing when the viewer has no link, no check, and no Habit, as for a List member', () => {
    const wrapper = mountThread()

    expect(wrapper.find('section').exists()).toBe(false)
  })
})
