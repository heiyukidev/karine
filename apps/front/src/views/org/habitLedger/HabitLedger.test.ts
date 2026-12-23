// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils'
import { find, range } from 'lodash'
import { defineComponent, h, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import HabitLedger from './HabitLedger.vue'

type FakeRow = {
  _id: string
  title: string
  rrule: string
  timezone: string
  phase: 'active' | 'ended' | 'archived'
  target: number
  count: number
  periodStartMs: number
  periodEndMs: number
  recentPeriods: Array<{ startMs: number; count: number }>
}

const { ledger, created } = vi.hoisted(() => ({
  ledger: { rows: null as unknown as { value: FakeRow[] } },
  created: [] as unknown[],
}))

/** The mocked Archive waits on `next`: resolve false for a failed Archive, or hold it for a slow one. */
const { archiveGate } = vi.hoisted(() => ({
  archiveGate: { next: async (): Promise<boolean> => true },
}))

const { thread } = vi.hoisted(() => ({
  thread: {
    periods: { value: [] as unknown[] },
    links: { value: [] as unknown[] },
    setCounting: (() => undefined) as (args: { linkId: string; counting: boolean }) => unknown,
    unlink: (() => undefined) as (args: { linkId: string }) => unknown,
  },
}))

vi.mock('@/hooks/useHabitLinks', async () => {
  const { ref } = await import('vue')
  thread.periods = ref([])
  thread.links = ref([])
  thread.setCounting = vi.fn()
  thread.unlink = vi.fn()
  return {
    useHabitLinksForHabit: () => ({ links: thread.links }),
    useHabitLinkWrites: () => ({
      setCounting: (args: { linkId: string; counting: boolean }) => thread.setCounting(args),
      unlink: (args: { linkId: string }) => thread.unlink(args),
      isPending: ref(false),
    }),
  }
})

const rowOf = (habitId: string) => find(ledger.rows.value, { _id: habitId }) as FakeRow
const bump = (habitId: string, delta: number) => {
  ledger.rows.value = ledger.rows.value.map((row) =>
    row._id === habitId
      ? {
          ...row,
          count: row.count + delta,
          recentPeriods: [{ startMs: row.periodStartMs, count: row.count + delta }, ...row.recentPeriods.slice(1)],
        }
      : row,
  )
}

vi.mock('@/hooks/habitLedger.hooks', () => ({
  useHabitLedger: () => {
    ledger.rows = ref<FakeRow[]>([])
    return { habits: ledger.rows, isLoading: ref(false), asOfMs: ref(0) }
  },
  useHabitHistory: () => ({ periods: thread.periods }),
  useHabitLedgerWrites: () => ({
    createHabit: async (args: { title: string; rrule: string; target: number; timezone: string }) => {
      created.push(args)
      ledger.rows.value = [
        ...ledger.rows.value,
        {
          _id: `habit_${created.length}`,
          title: args.title,
          rrule: args.rrule,
          timezone: 'Africa/Tunis',
          phase: 'active',
          target: args.target,
          count: 0,
          periodStartMs: Date.UTC(2026, 2, 1, 23),
          periodEndMs: Date.UTC(2026, 2, 8, 23) - 1,
          recentPeriods: [
            { startMs: Date.UTC(2026, 2, 1, 23), count: 0 },
            { startMs: Date.UTC(2026, 1, 22, 23), count: 0 },
          ],
        },
      ]
      return true
    },
    isCreating: ref(false),
    editHabit: async ({ habitId, ...fields }: { habitId: string; title: string; target: number; rrule: string }) => {
      ledger.rows.value = ledger.rows.value.map((row) => (row._id === habitId ? { ...row, ...fields } : row))
      return true
    },
    done: async ({ habitId }: { habitId: string }) => bump(habitId, 1),
    undo: async ({ habitId }: { habitId: string }) => bump(habitId, rowOf(habitId).count > 0 ? -1 : 0),
    addToPeriod: vi.fn(),
    lifecycle: {
      end: async ({ habitId }: { habitId: string }) => {
        ledger.rows.value = ledger.rows.value.map((row) => (row._id === habitId ? { ...row, phase: 'ended' } : row))
      },
      resume: vi.fn(),
      archive: async ({ habitId }: { habitId: string }) => {
        if (!(await archiveGate.next())) return
        ledger.rows.value = ledger.rows.value.map((row) => (row._id === habitId ? { ...row, phase: 'archived' } : row))
      },
      restore: vi.fn(),
    },
    isPendingFor: () => false,
  }),
}))

const { reminders } = vi.hoisted(() => ({
  reminders: {
    saved: null as unknown as { value: Array<{ _id: string; hour: number; minute: number; days: unknown }> },
    create: vi.fn(),
    update: vi.fn(async () => undefined),
    remove: vi.fn(),
  },
}))

vi.mock('@/hooks/useHabitReminders', async () => {
  const { ref } = await import('vue')
  reminders.saved = ref([])
  reminders.create.mockImplementation(async (cadence: { hour: number; minute: number; days: unknown }) => {
    const _id = `reminder_${reminders.saved.value.length + 1}`
    reminders.saved.value = [...reminders.saved.value, { _id, ...cadence }]
    return _id
  })
  reminders.remove.mockImplementation(async (reminderId: string) => {
    reminders.saved.value = reminders.saved.value.filter((row) => row._id !== reminderId)
  })
  return {
    useHabitReminders: () => ({
      saved: reminders.saved,
      create: reminders.create,
      update: reminders.update,
      remove: reminders.remove,
    }),
  }
})

vi.mock('@/lib/toast', () => ({ notify: vi.fn() }))

vi.mock('@/hooks/useTaskShell', async () => {
  const { computed } = await import('vue')
  return { useShellHeading: () => computed(() => ({ show: true, noun: 'Tasks' })) }
})

vi.mock('vue-router', () => ({
  useRoute: () => ({ name: 'org-habits', params: { orgId: 'org-1' } }),
}))

vi.mock('@/components/atoms/RekaModal.vue', () => ({
  default: {
    name: 'RekaModal',
    props: { isOpen: { type: Boolean, default: false } },
    template: '<div v-if="isOpen" role="dialog"><slot name="title" /><slot name="content" /></div>',
  },
}))

const ListFrameStub = defineComponent({
  setup:
    (_, { slots }) =>
    () =>
      h('div', slots.default?.()),
})

const clickButton = async (wrapper: ReturnType<typeof mount>, label: string) => {
  const button = wrapper
    .findAll('button')
    .find((item) => item.text() === label || item.attributes('aria-label') === label)
  if (!button) throw new Error(`missing button ${label}`)
  await button.trigger('click')
  await flushPromises()
}

const addHabit = async (
  wrapper: ReturnType<typeof mount>,
  { title, target, period }: { title: string; target?: number; period?: string },
) => {
  await clickButton(wrapper, 'New habit')
  await wrapper.find('input[name="title"]').setValue(title)
  if (target !== undefined) await wrapper.find('input[name="target"]').setValue(target)
  if (period !== undefined) await wrapper.find('select[name="period"]').setValue(period)
  await wrapper.find('form').trigger('submit')
  await flushPromises()
}

describe('A user keeps gym twice a week on the ledger', () => {
  it('creates Gym 2 per week, checks in twice for 2/2 this week, and Undo leaves 1/2', async () => {
    const wrapper = mount(HabitLedger, { global: { stubs: { ListFrame: ListFrameStub } } })

    await addHabit(wrapper, { title: 'Gym', target: 2, period: 'FREQ=WEEKLY;INTERVAL=1' })

    expect(created).toEqual([expect.objectContaining({ title: 'Gym', target: 2, rrule: 'FREQ=WEEKLY;INTERVAL=1' })])
    expect(wrapper.text()).toContain('0/2 this week')

    await clickButton(wrapper, 'Done')
    await clickButton(wrapper, 'Done')
    expect(wrapper.text()).toContain('2/2 this week')

    await clickButton(wrapper, 'Undo')
    expect(wrapper.text()).toContain('1/2 this week')
  })

  it('adds an 8:00 Reminder on Gym, reads quiet after two checks, and removes it', async () => {
    const wrapper = mount(HabitLedger, { global: { stubs: { ListFrame: ListFrameStub } } })
    await addHabit(wrapper, { title: 'Gym', target: 2 })

    await wrapper.find('button[aria-expanded="false"]').trigger('click')
    expect(wrapper.text()).toContain('Reminders')
    await clickButton(wrapper, '+ Add reminder')
    await wrapper.find('input[type="time"]').setValue('08:00')
    await wrapper.find('input[type="time"]').trigger('change')
    await flushPromises()

    expect(reminders.create).toHaveBeenCalledWith({ hour: 8, minute: 0, days: { kind: 'every_day' } })
    expect(wrapper.text()).toContain('Fires until 2 this week. 0/2 so far.')

    await clickButton(wrapper, 'Done')
    await clickButton(wrapper, 'Done')
    expect(wrapper.text()).toContain('Quiet for the rest of this week. 2/2 met. Fires again if a check is undone.')

    await wrapper.find('button[aria-label="Remove reminder"]').trigger('click')
    await flushPromises()
    expect(reminders.remove).toHaveBeenCalledWith('reminder_1')
    expect(wrapper.find('input[type="time"]').exists()).toBe(false)
  })
})

describe('The Habit history is one thread of links and checks', () => {
  it('names a Complete-sourced check by its Task, keeps a Done check apart, and turns counting on from the link', async () => {
    const wrapper = mount(HabitLedger, { global: { stubs: { ListFrame: ListFrameStub } } })
    await addHabit(wrapper, { title: 'Gym' })
    const weekStart = Date.UTC(2026, 2, 1, 23)
    thread.periods.value = [
      {
        startMs: weekStart,
        endMs: Date.UTC(2026, 2, 8, 23) - 1,
        count: 2,
        checks: [
          { _id: 'check_done', at: weekStart + 9 * 3_600_000, source: { kind: 'done' } },
          {
            _id: 'check_bag',
            at: weekStart + 30 * 3_600_000,
            source: { kind: 'taskComplete', taskId: 'task_bag', completeId: 'task_bag' },
            taskTitle: 'Pack the gym bag',
          },
        ],
      },
    ]
    thread.links.value = [
      {
        _id: 'link_bag',
        habitId: 'habit_x',
        taskId: 'task_bag',
        counting: false,
        taskTitle: 'Pack the gym bag',
        linkedAt: weekStart + 3_600_000,
      },
    ]

    await wrapper.find('button[aria-expanded="false"]').trigger('click')
    await flushPromises()

    const entries = wrapper.findAll('[data-entry]')
    expect(entries.map((entry) => entry.attributes('data-entry'))).toEqual(['check', 'check', 'link'])
    expect(entries[0]?.text()).toContain('Complete of Pack the gym bag')
    expect(entries[1]?.text()).toBe('Mon 09:00')
    expect(entries[1]?.attributes('title')).toContain('Done')
    expect(entries[2]?.text()).toContain('Linked Pack the gym bag')
    expect(entries[2]?.text()).toContain('Does not count')

    await entries[2]?.find('button[role="switch"]').trigger('click')
    expect(thread.setCounting).toHaveBeenCalledWith({ linkId: 'link_bag', counting: true })
  })
})

describe('A new Habit is made in a dialog, not a form above the ledger', () => {
  it('keeps the ledger free of a form until New habit opens the dialog, and closes it once the Habit exists', async () => {
    const wrapper = mount(HabitLedger, { global: { stubs: { ListFrame: ListFrameStub } } })
    expect(wrapper.find('form').exists()).toBe(false)

    await clickButton(wrapper, 'New habit')
    expect(wrapper.get('[role="dialog"]').text()).toContain('New habit')
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()

    await wrapper.find('input[name="title"]').setValue('Read')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(created.at(-1)).toEqual(expect.objectContaining({ title: 'Read', target: 1 }))
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(wrapper.find('section[aria-label="Read"]').exists()).toBe(true)
  })
})

describe('A Habit is edited in the same dialog, from its row', () => {
  it('lowers Take a pill from 3 a day to 1, and the row reads 0/1 today', async () => {
    const wrapper = mount(HabitLedger, { global: { stubs: { ListFrame: ListFrameStub } } })
    await addHabit(wrapper, { title: 'Take a pill', target: 3, period: 'FREQ=DAILY;INTERVAL=1' })
    expect(wrapper.text()).toContain('0/3')

    await clickButton(wrapper, 'Take a pill')
    await clickButton(wrapper, 'Edit')
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('Edit habit')
    expect((dialog.get('input[name="title"]').element as HTMLInputElement).value).toBe('Take a pill')
    expect((dialog.get('input[name="target"]').element as HTMLInputElement).value).toBe('3')
    expect((dialog.get('select[name="period"]').element as HTMLSelectElement).value).toBe('FREQ=DAILY;INTERVAL=1')

    await dialog.get('input[name="target"]').setValue(1)
    await dialog.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('0/1')
    expect(wrapper.text()).not.toContain('0/3')
  })
})

describe('Archived Habits stay out of the ledger until asked for', () => {
  const archiveGym = () => {
    ledger.rows.value = ledger.rows.value.map((row) => (row.title === 'Gym' ? { ...row, phase: 'archived' } : row))
  }

  it('hides an archived Habit on the page, and Show archived brings it back', async () => {
    const wrapper = mount(HabitLedger, { global: { stubs: { ListFrame: ListFrameStub } } })
    await addHabit(wrapper, { title: 'Gym' })
    await addHabit(wrapper, { title: 'Read' })
    archiveGym()
    await flushPromises()

    expect(wrapper.findAll('section').map((section) => section.attributes('aria-label'))).toEqual(['Read'])
    await clickButton(wrapper, 'Show archived (1)')
    expect(wrapper.findAll('section').map((section) => section.attributes('aria-label'))).toEqual(['Gym', 'Read'])
    await clickButton(wrapper, 'Hide archived')
    expect(wrapper.findAll('section')).toHaveLength(1)
  })

  it('moves focus to the next row when Archive takes a Habit out of the ledger', async () => {
    const wrapper = mount(HabitLedger, {
      attachTo: document.body,
      global: { stubs: { ListFrame: ListFrameStub } },
    })
    await addHabit(wrapper, { title: 'Gym' })
    await addHabit(wrapper, { title: 'Read' })
    await wrapper.get('section[aria-label="Gym"] button[aria-expanded]').trigger('click')
    await clickButton(wrapper, 'Archive')
    await flushPromises()

    expect(wrapper.find('section[aria-label="Gym"]').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('section[aria-label="Read"] button[aria-expanded]').element)
    wrapper.unmount()
  })

  it('leaves the row and puts focus back on Archive when it fails', async () => {
    let land = (_archived: boolean) => {}
    archiveGate.next = () => new Promise((resolve) => (land = resolve))
    const wrapper = mount(HabitLedger, { attachTo: document.body, global: { stubs: { ListFrame: ListFrameStub } } })
    await addHabit(wrapper, { title: 'Gym' })
    await addHabit(wrapper, { title: 'Read' })
    await wrapper.get('section[aria-label="Gym"] button[aria-expanded]').trigger('click')
    const archiveButton = wrapper.get('section[aria-label="Gym"] button[data-verb="archive"]')
    ;(archiveButton.element as HTMLElement).focus()
    await archiveButton.trigger('click')
    // A browser drops focus from a button that turns disabled while its verb runs.
    ;(archiveButton.element as HTMLElement).blur()
    land(false)
    await flushPromises()

    expect(wrapper.find('section[aria-label="Gym"]').exists()).toBe(true)
    expect(document.activeElement).toBe(archiveButton.element)
    wrapper.unmount()
    archiveGate.next = async () => true
  })

  it('puts focus on Resume when End swaps the button out', async () => {
    const wrapper = mount(HabitLedger, { attachTo: document.body, global: { stubs: { ListFrame: ListFrameStub } } })
    await addHabit(wrapper, { title: 'Gym' })
    await wrapper.get('section[aria-label="Gym"] button[aria-expanded]').trigger('click')
    await wrapper.get('section[aria-label="Gym"] button[data-verb="end"]').trigger('click')
    await flushPromises()

    expect(document.activeElement).toBe(wrapper.get('section[aria-label="Gym"] button[data-verb="resume"]').element)
    wrapper.unmount()
  })

  it('leaves focus alone once the User clicks outside the ledger during a slow Archive', async () => {
    let land = (_archived: boolean) => {}
    archiveGate.next = () => new Promise((resolve) => (land = resolve))
    const wrapper = mount(HabitLedger, { attachTo: document.body, global: { stubs: { ListFrame: ListFrameStub } } })
    await addHabit(wrapper, { title: 'Gym' })
    await addHabit(wrapper, { title: 'Read' })
    await wrapper.get('section[aria-label="Gym"] button[aria-expanded]').trigger('click')
    await wrapper.get('section[aria-label="Gym"] button[data-verb="archive"]').trigger('click')
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    land(true)
    await flushPromises()

    expect(document.activeElement).toBe(document.body)
    wrapper.unmount()
    archiveGate.next = async () => true
  })

  it('leaves focus where the User moved it while a slow Archive runs', async () => {
    let land = (_archived: boolean) => {}
    archiveGate.next = () => new Promise((resolve) => (land = resolve))
    const elsewhere = document.body.appendChild(document.createElement('input'))
    const wrapper = mount(HabitLedger, { attachTo: document.body, global: { stubs: { ListFrame: ListFrameStub } } })
    await addHabit(wrapper, { title: 'Gym' })
    await addHabit(wrapper, { title: 'Read' })
    await wrapper.get('section[aria-label="Gym"] button[aria-expanded]').trigger('click')
    await wrapper.get('section[aria-label="Gym"] button[data-verb="archive"]').trigger('click')
    elsewhere.focus()
    land(true)
    await flushPromises()

    expect(wrapper.find('section[aria-label="Gym"]').exists()).toBe(false)
    expect(document.activeElement).toBe(elsewhere)
    wrapper.unmount()
    elsewhere.remove()
    archiveGate.next = async () => true
  })
})

// jsdom runs no media queries, so this pins the classes.
describe('The Habits ledger fits a narrow window', () => {
  it('shows every period the wide row shows, narrowing the tap areas evenly instead of hiding the oldest', async () => {
    const wrapper = mount(HabitLedger, { global: { stubs: { ListFrame: ListFrameStub } } })
    await addHabit(wrapper, { title: 'Gym' })
    // Six periods, as the ledger sends: the old narrow row hid all but the latest three.
    const weekMs = 7 * 24 * 60 * 60 * 1000
    ledger.rows.value = ledger.rows.value.map((row) => ({
      ...row,
      recentPeriods: range(6).map((weeksAgo) => ({ startMs: row.periodStartMs - weeksAgo * weekMs, count: 0 })),
    }))
    await flushPromises()

    const bars = wrapper.findAll('section[aria-label="Gym"] button[aria-pressed]')
    expect(bars).toHaveLength(6)
    for (const bar of bars) {
      expect(bar.classes()).not.toContain('hidden')
      expect(bar.classes()).toContain('flex-1')
    }
  })
})
