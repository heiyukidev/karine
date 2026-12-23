// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils'
import { DateTime } from 'luxon'
import { getUserTimezone } from '@karine/datetime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TaskReminders from './TaskReminders.vue'

const { saved, create, update, remove } = vi.hoisted(() => ({
  saved: {
    value: [] as Array<{
      _id: string
      hour: number
      minute: number
      days: unknown
      at: number
      untilDone: boolean
    }>,
  },
  create: vi.fn(async () => 'reminder-new'),
  update: vi.fn(async () => undefined),
  remove: vi.fn(async () => undefined),
}))

vi.mock('@/hooks/useTaskReminders', async () => {
  const { ref } = await import('vue')
  return {
    useTaskReminders: () => {
      const savedRef = ref(saved.value)
      return { saved: savedRef, create, update, remove }
    },
  }
})

vi.mock('@/lib/toast', () => ({ notify: vi.fn() }))

const zone = getUserTimezone()
// A time-specific start two days out, so Notify can prefill a one-shot at it.
const DUE_AT_FIVE = DateTime.now()
  .setZone(zone)
  .plus({ days: 2 })
  .set({ hour: 17, minute: 0, second: 0, millisecond: 0 })
  .toMillis()
const NINE_YESTERDAY = DateTime.now()
  .setZone(zone)
  .minus({ days: 1 })
  .set({ hour: 9, minute: 0, second: 0, millisecond: 0 })
  .toMillis()

const mountReminders = (props: { dueTimeMs?: number | null; isComplete?: boolean } = {}) =>
  mount(TaskReminders, {
    props: {
      taskId: 'task-1',
      dueTimeMs: props.dueTimeMs ?? null,
      isComplete: props.isComplete ?? false,
    },
    attachTo: document.body,
  })

describe('TaskReminders', () => {
  beforeEach(() => {
    saved.value = []
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ''
  })

  it('Notify saves one one-shot Reminder at a future time-specific start', async () => {
    const wrapper = mountReminders({ dueTimeMs: DUE_AT_FIVE })
    const notifyButton = wrapper.findAll('button').find((button) => button.text() === 'Notify')
    await notifyButton!.trigger('click')
    await flushPromises()

    expect(create).toHaveBeenCalledOnce()
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ at: DUE_AT_FIVE, untilDone: false }))
  })

  it('does not save an Until done row that has no day, and says to pick one', async () => {
    saved.value = [
      {
        _id: 'r1',
        hour: 9,
        minute: 0,
        days: { kind: 'weekdays', days: [2] },
        at: DUE_AT_FIVE,
        untilDone: true,
      },
    ]
    const wrapper = mountReminders()
    await wrapper.find('button[aria-pressed="true"]').trigger('click')
    await flushPromises()

    expect(update).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Pick a day to repeat on.')
  })

  it('strikes through a one-shot that has rung', () => {
    saved.value = [
      {
        _id: 'r1',
        hour: 9,
        minute: 0,
        days: { kind: 'every_day' },
        at: NINE_YESTERDAY,
        untilDone: false,
      },
    ]
    const wrapper = mountReminders()
    expect(wrapper.text()).toContain('Rang')
    expect(wrapper.find('button.line-through').exists()).toBe(true)
  })

  it('shows the cutover banner once, until dismissed in this browser', async () => {
    const wrapper = mountReminders({ dueTimeMs: DUE_AT_FIVE })
    expect(wrapper.text()).toContain('A start no longer pings.')

    await wrapper.find('button[aria-label="Dismiss"]').trigger('click')
    expect(wrapper.text()).not.toContain('A start no longer pings.')
    expect(mountReminders({ dueTimeMs: DUE_AT_FIVE }).text()).not.toContain('A start no longer pings.')
  })

  it('pauses Until done Reminders while the Task is complete', () => {
    saved.value = [
      {
        _id: 'r1',
        hour: 9,
        minute: 0,
        days: { kind: 'every_day' },
        at: DUE_AT_FIVE,
        untilDone: true,
      },
    ]
    const wrapper = mountReminders({ isComplete: true })
    expect(wrapper.text()).toContain('Until done Reminders are paused while this task is complete.')
    expect(wrapper.find('[data-reminder-key]').classes()).toContain('opacity-50')
  })
})
