// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const notify = vi.hoisted(() => vi.fn())

vi.mock('@/lib/toast', () => ({
  notify: (payload: unknown) => notify(payload),
}))

vi.mock('@/hooks/team.hooks', () => ({
  useTeams: () => ({
    teams: ref([{ _id: 'team_1', id: 'team_1', name: 'Inbox', orgId: 'org_1' }]),
  }),
}))

import DashboardForm from './DashboardForm.vue'

const mountForm = (inlineNameError = false) => {
  const submitFn = vi.fn(async () => undefined)
  const wrapper = mount(DashboardForm, {
    props: { orgId: 'org_1', submitFn, inlineNameError },
    attachTo: document.body,
  })
  return { wrapper, submitFn }
}

describe('DashboardForm empty name', () => {
  beforeEach(() => {
    notify.mockClear()
  })

  it('notifies and leaves the checked team selected without writing', async () => {
    const { wrapper, submitFn } = mountForm()
    const checkbox = wrapper.get('input[type="checkbox"]')
    await checkbox.setValue(true)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(submitFn).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith({ title: 'Name is required', type: 'error' })
    expect(wrapper.text()).not.toContain('Name is required')
    expect((checkbox.element as HTMLInputElement).checked).toBe(true)

    wrapper.unmount()
  })

  it('shows the required-name error in the form when the dialog asks for it', async () => {
    const { wrapper, submitFn } = mountForm(true)
    const checkbox = wrapper.get('input[type="checkbox"]')
    await checkbox.setValue(true)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(submitFn).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith({ title: 'Name is required', type: 'error' })
    expect(wrapper.text()).toContain('Name is required')
    expect((checkbox.element as HTMLInputElement).checked).toBe(true)

    wrapper.unmount()
  })
})
