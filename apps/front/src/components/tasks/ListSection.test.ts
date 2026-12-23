// @vitest-environment jsdom

import { defineComponent, nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { AccordionRoot } from 'reka-ui'
import ListSection from './ListSection.vue'

vi.mock('@/components/tasks/ListElement.vue', () => ({
  default: {
    name: 'ListElement',
    props: ['task', 'children'],
    template: '<p>{{ task.title }}</p>',
  },
}))

const nodes = [
  {
    task: { id: 'task-1', title: 'Buy milk' },
    children: [],
  },
]

const Harness = defineComponent({
  name: 'ListSectionHarness',
  components: { AccordionRoot, ListSection },
  props: {
    openDefault: { type: Boolean, default: false },
    forceOpen: { type: Boolean, default: false },
  },
  setup() {
    return { nodes }
  },
  template: `
    <AccordionRoot type="multiple">
      <ListSection
        bucket-key="noDueDate"
        label="No start date"
        :count="1"
        :nodes="nodes"
        :open-default="openDefault"
        :force-open="forceOpen"
      />
    </AccordionRoot>
  `,
})

const TwoOpenSections = defineComponent({
  name: 'TwoOpenSections',
  components: { AccordionRoot, ListSection },
  setup() {
    return {
      overdue: [{ task: { id: 'task-rent', title: 'Pay rent' }, children: [] }],
      noDueDate: [{ task: { id: 'task-milk', title: 'Buy milk' }, children: [] }],
    }
  },
  template: `
    <AccordionRoot type="multiple">
      <ListSection
        bucket-key="overdue"
        label="Late"
        :count="1"
        :nodes="overdue"
        open-default
      />
      <ListSection
        bucket-key="noDueDate"
        label="No start date"
        :count="1"
        :nodes="noDueDate"
        open-default
      />
    </AccordionRoot>
  `,
})

function headerNamed(wrapper: ReturnType<typeof mount>, label: string) {
  const button = wrapper.findAll('button').find((item) => item.text().includes(label))
  if (!button) throw new Error(`missing header ${label}`)
  return button
}

function mountSection(props: { openDefault?: boolean; forceOpen?: boolean } = {}) {
  return mount(Harness, { props })
}

function openState(wrapper: ReturnType<typeof mountSection>) {
  const button = wrapper.get('button')
  return {
    expanded: button.attributes('aria-expanded'),
    showsTask: wrapper.text().includes('Buy milk'),
    chevronOpen: button.get('svg').classes().includes('rotate-90'),
  }
}

async function clickHeader(wrapper: ReturnType<typeof mountSection>) {
  await wrapper.get('button').trigger('click')
  await flushPromises()
  await nextTick()
}

describe('ListSection', () => {
  it('opens on the first header click and closes on the next', async () => {
    const wrapper = mountSection()

    expect(openState(wrapper)).toEqual({
      expanded: 'false',
      showsTask: false,
      chevronOpen: false,
    })

    await clickHeader(wrapper)

    expect(openState(wrapper)).toEqual({
      expanded: 'true',
      showsTask: true,
      chevronOpen: true,
    })

    await clickHeader(wrapper)

    expect(openState(wrapper)).toEqual({
      expanded: 'false',
      showsTask: false,
      chevronOpen: false,
    })
  })

  it('starts open when openDefault is set, with the tasks visible and aria-expanded true', async () => {
    const wrapper = mountSection({ openDefault: true })

    expect(openState(wrapper)).toEqual({
      expanded: 'true',
      showsTask: true,
      chevronOpen: true,
    })

    await clickHeader(wrapper)

    expect(openState(wrapper)).toEqual({
      expanded: 'false',
      showsTask: false,
      chevronOpen: false,
    })

    await clickHeader(wrapper)

    expect(openState(wrapper)).toEqual({
      expanded: 'true',
      showsTask: true,
      chevronOpen: true,
    })
  })

  it('keeps every openDefault section open, then closes only the one that was clicked', async () => {
    const wrapper = mount(TwoOpenSections)

    expect(wrapper.text()).toContain('Pay rent')
    expect(wrapper.text()).toContain('Buy milk')
    expect(headerNamed(wrapper, 'Late').attributes('aria-expanded')).toBe('true')
    expect(headerNamed(wrapper, 'No start date').attributes('aria-expanded')).toBe('true')

    await headerNamed(wrapper, 'No start date').trigger('click')
    await flushPromises()
    await nextTick()

    expect(headerNamed(wrapper, 'Late').attributes('aria-expanded')).toBe('true')
    expect(wrapper.text()).toContain('Pay rent')
    expect(headerNamed(wrapper, 'No start date').attributes('aria-expanded')).toBe('false')
    expect(wrapper.text()).not.toContain('Buy milk')
    expect(headerNamed(wrapper, 'No start date').get('svg').classes()).not.toContain('rotate-90')
  })

  it('shows the tasks when forceOpen becomes true', async () => {
    const wrapper = mountSection()

    expect(openState(wrapper).showsTask).toBe(false)

    await wrapper.setProps({ forceOpen: true })
    await flushPromises()

    expect(openState(wrapper)).toEqual({
      expanded: 'true',
      showsTask: true,
      chevronOpen: true,
    })
  })
})
