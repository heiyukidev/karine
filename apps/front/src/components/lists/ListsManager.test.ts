// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const updateTeam = vi.hoisted(() => vi.fn(async (_teamId: string, _patch: { name?: string }) => null))
const notify = vi.hoisted(() => vi.fn())

vi.mock('@/lib/toast', () => ({ notify }))
vi.mock('@/composables/useConfirmDialog', () => ({
  presentConfirm: vi.fn(async () => true),
}))
vi.mock('@/hooks/me.hooks', () => ({ useMe: () => ref({ _id: 'user_1' }) }))
vi.mock('@/hooks/listSharing.hooks', () => ({ useOwnedTeams: () => ({ ownedTeams: ref([]) }) }))
vi.mock('@/hooks/team.hooks', () => ({
  useAllTeams: () => ({
    teams: ref([
      { _id: 'team_inbox', name: 'Inbox', orgId: 'org_1', isActive: true, isDeletable: false },
      { _id: 'team_work', name: 'Work', orgId: 'org_1', isActive: true, isDeletable: true },
    ]),
    isPending: ref(false),
  }),
  useUpdateTeam: () => updateTeam,
  useArchiveTeam: () => vi.fn(),
  useUnarchiveTeam: () => vi.fn(),
}))
vi.mock('@/components/lists/ListShareSheet.vue', () => ({ default: { name: 'ListShareSheet', template: '<div />' } }))

import ListsManager from './ListsManager.vue'

const buttonNamed = (wrapper: ReturnType<typeof mount>, name: string) =>
  wrapper.findAll('button').filter((button) => button.text() === name)

describe('ListsManager', () => {
  beforeEach(() => {
    updateTeam.mockClear()
    notify.mockClear()
  })

  it('offers no create row and no Delete: those stay in the sidebar', () => {
    const wrapper = mount(ListsManager, { props: { orgId: 'org_1' } })

    expect(wrapper.find('input[aria-label="New list name"]').exists()).toBe(false)
    expect(buttonNamed(wrapper, 'Delete')).toHaveLength(0)
    expect(buttonNamed(wrapper, 'Archive')).toHaveLength(1)
  })

  it('renames a List through the Manage catalog save: trimmed, then the edit row closes', async () => {
    const wrapper = mount(ListsManager, { props: { orgId: 'org_1' } })

    await buttonNamed(wrapper, 'Edit')[1].trigger('click')
    await wrapper.get('input[type="text"]').setValue('  Deep work  ')
    await buttonNamed(wrapper, 'Save')[0].trigger('click')
    await flushPromises()

    expect(updateTeam).toHaveBeenCalledWith('team_work', { name: 'Deep work' })
    expect(buttonNamed(wrapper, 'Save')).toHaveLength(0)
  })

  it('keeps the edit row open with the shared save error when the rename fails', async () => {
    updateTeam.mockRejectedValueOnce(new Error('boom'))
    const wrapper = mount(ListsManager, { props: { orgId: 'org_1' } })

    await buttonNamed(wrapper, 'Edit')[1].trigger('click')
    await wrapper.get('input[type="text"]').setValue('Deep work')
    await buttonNamed(wrapper, 'Save')[0].trigger('click')
    await flushPromises()

    expect(notify).toHaveBeenCalledWith({ title: 'Error', text: 'Could not save. Please try again.', type: 'error' })
    expect(wrapper.text()).not.toContain('Failed to save list name.')
    expect(buttonNamed(wrapper, 'Save')).toHaveLength(1)
  })

  it('says a blank rename needs a name, without writing', async () => {
    const wrapper = mount(ListsManager, { props: { orgId: 'org_1' } })

    await buttonNamed(wrapper, 'Edit')[1].trigger('click')
    await wrapper.get('input[type="text"]').setValue('   ')
    await buttonNamed(wrapper, 'Save')[0].trigger('click')
    await flushPromises()

    expect(updateTeam).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('List name cannot be empty.')
    expect(buttonNamed(wrapper, 'Save')).toHaveLength(1)
  })

  it('drops the blank-name message when the rename is cancelled', async () => {
    const wrapper = mount(ListsManager, { props: { orgId: 'org_1' } })

    await buttonNamed(wrapper, 'Edit')[1].trigger('click')
    await wrapper.get('input[type="text"]').setValue('')
    await buttonNamed(wrapper, 'Save')[0].trigger('click')
    await buttonNamed(wrapper, 'Cancel')[0].trigger('click')
    await flushPromises()

    expect(wrapper.text()).not.toContain('List name cannot be empty.')
  })
})
