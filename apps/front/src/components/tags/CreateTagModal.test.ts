// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const createTag = vi.hoisted(() => vi.fn(async () => ({ _id: 'tag_1', id: 'tag_1', title: 'Leroy' })))
const notify = vi.hoisted(() => vi.fn())
const routeParams = vi.hoisted(() => ({ value: {} as Record<string, string> }))
const teams = vi.hoisted(() => ({ value: [] as unknown[] }))

vi.mock('@/lib/toast', () => ({
  notify: (payload: unknown) => notify(payload),
}))

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: routeParams.value }),
}))

vi.mock('@/hooks/tag.hooks', () => ({
  useCreateTag: () => createTag,
}))

vi.mock('@/hooks/team.hooks', () => ({
  useTeams: () => ({ teams: ref(teams.value), isPending: ref(false) }),
}))

vi.mock('@/components/atoms/RekaModal.vue', () => ({
  default: {
    name: 'RekaModal',
    props: { isOpen: { type: Boolean, default: false } },
    template: '<div v-if="isOpen"><slot name="title" /><slot name="content" /></div>',
  },
}))

import { DEFAULT_TAG_COLOR } from '@/constants/colors'
import CreateTagModal from './CreateTagModal.vue'

const mountOpen = () =>
  mount(CreateTagModal, {
    props: { isOpen: true },
    attachTo: document.body,
  })

describe('CreateTagModal', () => {
  beforeEach(() => {
    createTag.mockClear()
    notify.mockClear()
    routeParams.value = { orgId: 'org_1', teamId: 'team_1' }
    teams.value = []
  })

  it('keeps the dialog open and does not create a tag when the name is empty', async () => {
    const wrapper = mountOpen()

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(createTag).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith({ title: 'Name is required', type: 'error' })
    expect(wrapper.get('form').isVisible()).toBe(true)
    expect(wrapper.emitted('update:isOpen')).toBeUndefined()

    wrapper.unmount()
  })

  it('creates a tag when the name is present', async () => {
    const wrapper = mountOpen()

    await wrapper.get('input').setValue('Leroy')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(createTag).toHaveBeenCalledWith({ teamId: 'team_1', title: 'Leroy', color: DEFAULT_TAG_COLOR })
    expect(wrapper.emitted('update:isOpen')?.at(-1)).toEqual([false])

    wrapper.unmount()
  })

  describe('on a route with no List, like Today', () => {
    const list = (id: string, name: string, orgId = 'org_1', isDeletable = true) => ({
      _id: id,
      id,
      name,
      orgId,
      isDeletable,
      isActive: true,
    })

    beforeEach(() => {
      routeParams.value = { orgId: 'org_1' }
    })

    it("puts the tag on the Org's Inbox when the User is in it", async () => {
      teams.value = [list('team_shared', 'Shared'), list('team_inbox', 'Inbox', 'org_1', false)]
      const wrapper = mountOpen()

      expect(wrapper.find('select').exists()).toBe(false)
      await wrapper.get('input').setValue('Leroy')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(createTag).toHaveBeenCalledWith({ teamId: 'team_inbox', title: 'Leroy', color: DEFAULT_TAG_COLOR })
      wrapper.unmount()
    })

    it('lets a User outside the Inbox pick one of their Lists', async () => {
      teams.value = [list('team_a', 'Shared A'), list('team_b', 'Shared B'), list('team_other', 'Elsewhere', 'org_2')]
      const wrapper = mountOpen()

      const options = wrapper.findAll('option').map((option) => option.text())
      expect(options).toEqual(['Shared A', 'Shared B'])
      await wrapper.get('select').setValue('team_b')
      await wrapper.get('input').setValue('Leroy')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(createTag).toHaveBeenCalledWith({ teamId: 'team_b', title: 'Leroy', color: DEFAULT_TAG_COLOR })
      wrapper.unmount()
    })

    it('uses the only List a User outside the Inbox has', async () => {
      teams.value = [list('team_shared', 'Shared')]
      const wrapper = mountOpen()

      expect(wrapper.find('select').exists()).toBe(false)
      await wrapper.get('input').setValue('Leroy')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(createTag).toHaveBeenCalledWith({ teamId: 'team_shared', title: 'Leroy', color: DEFAULT_TAG_COLOR })
      wrapper.unmount()
    })

    it('says why when the User has no List in the Org', async () => {
      teams.value = [list('team_other', 'Elsewhere', 'org_2')]
      const wrapper = mountOpen()

      expect(wrapper.get('[role="alert"]').text()).toBe('Join a List in this organization to create tags.')
      await wrapper.get('input').setValue('Leroy')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(createTag).not.toHaveBeenCalled()
      expect(notify).toHaveBeenCalledWith({
        title: 'No List for this tag',
        text: 'Join a List in this organization to create tags.',
        type: 'error',
      })
      expect(wrapper.emitted('update:isOpen')).toBeUndefined()
      wrapper.unmount()
    })
  })
})
